const { GatewayIntentBits, Routes, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonStyle } = require('discord.js');
const botconfig = require('./botconfig');
const senders = require('./senders');
const optout = require('./optout');
const memberStats = require('./stats');
const message = require('./message');
const dmall = require('./dmall');
const embed = require('./embed');
const {
  tb, row, panel, button, sel, container,
  red, gold, flags_v2, flags_ephemeral, flags_plain,
} = require('./ui');

// Panneau .dmall du Multibot : reprise complete de la commande et des embeds du fichier d'origine,
// avec les emojis retires. Le moteur d'envoi et les donnees (tokens par membre, .dm off) sont ceux de Glow Bots.

const FOOTER = '© Glow Bots';
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const FILE_TIMEOUT_MS = 60000;
const VERIFY_CONCURRENCY = 6;

// userId -> configuration DMall en cours (message, bots choisis, serveurs, membres).
const configs = new Map();
// id du message du panneau -> userId (pour reserver le panneau a son auteur).
const panelOwners = new Map();
// userId -> etat du DMall en cours (arret demande).
const runs = new Map();

function prefix() {
  return botconfig.get().prefix || '.';
}

function cut(s, n = 100) {
  const v = String(s ?? '');
  return v.length > n ? v.slice(0, n - 1) + '…' : v;
}

function configOf(userId) {
  const id = String(userId);
  let c = configs.get(id);
  if (!c) {
    c = { userId: id, message: null, selBots: [], fetchType: '', guilds: new Map(), members: [], panelMsg: null, panelMsgId: '' };
    configs.set(id, c);
  }
  return c;
}

function canUse(message) {
  return Boolean(message?.guild);
}

function beginRun(userId) {
  const id = String(userId);
  if (runs.has(id)) return null;
  const state = { aborted: false, startedAt: Date.now(), wakes: new Set() };
  runs.set(id, state);
  return state;
}

function endRun(userId, state) {
  const id = String(userId);
  if (runs.get(id) === state) runs.delete(id);
}

function stopRun(userId) {
  const state = runs.get(String(userId));
  if (!state) return false;
  state.aborted = true;
  dmall.wake(state);
  return true;
}

function isRunning(userId) {
  return runs.has(String(userId));
}

// Message du panneau de configuration du membre (id enregistre, sinon recherche dans le salon).
async function findPanel(interaction, client) {
  const c = configOf(interaction.user.id);
  const channel = interaction.channel;
  if (c.panelMsg) return c.panelMsg;
  if (c.panelMsgId && channel?.messages?.fetch) {
    const m = await channel.messages.fetch(c.panelMsgId).catch(() => null);
    if (m) {
      c.panelMsg = m;
      return m;
    }
  }
  if (!channel?.messages?.fetch) return null;
  const messages = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  if (!messages) return null;
  const found = messages.find(
    (m) => m.author?.id === client?.user?.id && JSON.stringify(m.components ?? []).includes('Configuration du MultiDmall')
  );
  if (found) {
    c.panelMsg = found;
    c.panelMsgId = found.id;
  }
  return found || null;
}

async function updateMsg(interaction, client) {
  try {
    const main = await findPanel(interaction, client);
    if (!main) return false;
    const c = configOf(interaction.user.id);
    await main.edit({
      components: embed.configPanel(senders.rawTokens(c.userId), c.message, c.members.length, FOOTER, c.guilds.size),
      flags: flags_v2,
    });
    return true;
  } catch (err) {
    console.error('Erreur update:', err.message);
    return false;
  }
}

// Ouvre un nouveau panneau de configuration (.dmall ou mention du bot).
async function openPanel(message, client) {
  if (!canUse(message)) {
    return message.channel.send(container('Multibot', '**Serveur requis**\n-# Ouvre ton panel avec `.dmall` dans un serveur.')).catch(() => {});
  }
  const c = configOf(message.author.id);
  try {
    await senders.ensureLoaded();
  } catch {}
  try {
    const msg = await message.reply({
      components: embed.configPanel(senders.rawTokens(c.userId), c.message, c.members.length, FOOTER, c.guilds.size),
      flags: flags_v2,
      allowedMentions: { parse: [] },
    });
    c.panelMsg = msg;
    c.panelMsgId = msg.id;
    panelOwners.set(msg.id, c.userId);
    // Evite de garder trop d'anciens panneaux en memoire.
    if (panelOwners.size > 500) {
      const first = panelOwners.keys().next().value;
      if (first && first !== msg.id) panelOwners.delete(first);
    }
    return msg;
  } catch (e) {
    console.error('[dmall] envoi du panel impossible :', e.message);
  }
}

// Verifie un token aupres de Discord (GET /users/@me).
async function verify(token) {
  try {
    const opts = { headers: { Authorization: `Bot ${token}` } };
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') opts.signal = AbortSignal.timeout(15000);
    const res = await fetch('https://discord.com/api/v10/users/@me', opts);
    if (!res.ok) return { ok: false };
    const data = await res.json();
    if (!data?.id) return { ok: false };
    return { ok: true, user: data };
  } catch {
    return { ok: false };
  }
}

// Verifie les tokens en parallele et enregistre les valides (fusion avec ceux deja enregistres).
async function verifyAll(list, userId) {
  const unique = [...new Set((Array.isArray(list) ? list : []).map((t) => String(t).trim()).filter(Boolean))];
  const validTokens = [];
  let invalid = 0;
  let cursor = 0;
  const workers = Math.max(1, Math.min(VERIFY_CONCURRENCY, unique.length || 1));
  const worker = async () => {
    while (cursor < unique.length) {
      const token = unique[cursor++];
      const check = await verify(token);
      if (check.ok) validTokens.push(token);
      else invalid++;
    }
  };
  await Promise.all(Array.from({ length: workers }, () => worker()));

  const existing = senders.rawTokens(userId);
  const merged = [...new Set([...existing, ...validTokens])];
  const res = await senders.setTokens(userId, merged.join('\n')).catch(() => null);
  const total = res?.tokens ? res.tokens.length : merged.length;
  return { valid: validTokens.length, invalid, tokens: validTokens, total };
}

// ----- Boutons -----

async function handleAddTokens(interaction, client) {
  const blocks = [
    tb('## 〃 Ajouter des Tokens'),
    tb(
      "*Choisissez une méthode pour ajouter vos tokens au bot :*\n\n**Méthodes disponibles :**\n**Par formulaire :** Saisissez manuellement vos tokens.\n**Par fichier :** Envoyez un fichier `.txt` contenant vos tokens (un par ligne)."
    ),
    row(
      button('tokenform', 'Par formulaire', ButtonStyle.Primary),
      button('tokenfile', 'Par fichier', ButtonStyle.Primary)
    ),
    tb(`-# ${FOOTER}`),
  ];
  await interaction.reply({ components: [panel(blocks)], flags: flags_ephemeral });
}

async function handleTokenForm(interaction) {
  const modal = new ModalBuilder().setCustomId('tokensmodal').setTitle('Ajouter des Tokens');
  const input = new TextInputBuilder()
    .setCustomId('tokensinput')
    .setLabel('Tokens (séparés par des espaces ou retours)')
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(4000)
    .setRequired(true);
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

async function handleTokenFile(interaction, client) {
  await interaction.reply({ components: [embed.filePrompt(FOOTER)], flags: flags_ephemeral });

  const filter = (m) => m.author.id === interaction.user.id && m.attachments.size > 0;
  const collector = interaction.channel.createMessageCollector({ filter, time: FILE_TIMEOUT_MS, max: 1 });
  let handled = false;

  collector.on('collect', async (message) => {
    handled = true;
    try {
      const file = message.attachments.first();
      const ok = file && file.name.toLowerCase().endsWith('.txt') && file.size <= MAX_FILE_BYTES;
      await message.delete().catch(() => {});

      if (!ok) {
        await interaction
          .editReply({
            components: [panel([tb('## ***〃 Fichier refusé***\nLe fichier doit être un `.txt` de moins de 2 Mo.')], red)],
          })
          .catch(() => {});
        return;
      }

      const response = await fetch(file.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      const tokens = text.split(/\r?\n|,/).map((t) => t.trim()).filter(Boolean);

      if (!tokens.length) {
        await interaction
          .editReply({
            components: [panel([tb('## ***〃 Aucun token trouvé***\nLe fichier est vide.')], red)],
          })
          .catch(() => {});
        return;
      }

      const result = await verifyAll(tokens, interaction.user.id);
      await updateMsg(interaction, client);
      await interaction
        .editReply({ components: [embed.tokenResult(result.valid, result.invalid, result.total, FOOTER)] })
        .catch(() => {});
    } catch (err) {
      console.error('Erreur fichier tokens:', err.message);
      await interaction
        .editReply({
          components: [panel([tb('## ***〃 Erreur***\nImpossible de lire le fichier.')], red)],
        })
        .catch(() => {});
    }
  });

  collector.on('end', (collected) => {
    if (!handled && collected.size === 0) {
      interaction.followUp({ content: 'Temps écoulé, veuillez réessayer.', flags: flags_plain }).catch(() => {});
    }
  });
}

async function handleSetMessage(interaction, client) {
  const blocks = [
    tb('## 〃 Définir le Message'),
    tb(
      "*Choisissez le type de message à envoyer :*\n\n**Message :** texte simple.\n**Embed :** JSON d'embed (Discohook).\n**Component :** JSON Components V2.\n\nTexte + embed : possible ensemble.\n**Component (V2) :** on ne peut **pas** envoyer de texte ni d'embed avec."
    ),
    row(
      button('writemessage', 'Message', ButtonStyle.Primary),
      button('writeembed', 'Embed', ButtonStyle.Primary),
      button('writecomponent', 'Component', ButtonStyle.Primary)
    ),
    tb(`-# ${FOOTER}`),
  ];
  await interaction.reply({ components: [panel(blocks)], flags: flags_ephemeral });
}

async function handleWriteMessage(interaction) {
  const modal = new ModalBuilder().setCustomId('messagemodal').setTitle('〃 Définir le Message');
  const input = new TextInputBuilder()
    .setCustomId('messageinput')
    .setLabel('Message à envoyer')
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder('Exemple : Bonjour {user}, ça va ?')
    .setMaxLength(2000)
    .setRequired(true);
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

async function handleWriteEmbed(interaction) {
  const c = configOf(interaction.user.id);
  const modal = new ModalBuilder().setCustomId('embedmodal').setTitle('〃 Embed JSON');
  const input = new TextInputBuilder()
    .setCustomId('embedinput')
    .setLabel('Collez le JSON (Discohook)')
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder('{"content":null,"embeds":[{"title":"Titre","description":"...","color":5814783}]}')
    .setMaxLength(message.MAX_JSON)
    .setRequired(true);
  // Formulaire prerempli : l'embed actuel s'il existe, sinon un exemple valide a modifier.
  let value = message.EMBED_EXAMPLE;
  if (c.message?.kind === 'embed') {
    const current = JSON.stringify({ content: c.message.text || null, embeds: c.message.embeds || [] });
    if (current.length <= message.MAX_JSON) value = current;
  }
  input.setValue(value);
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

async function handleWriteComponent(interaction) {
  const c = configOf(interaction.user.id);
  const modal = new ModalBuilder().setCustomId('componentmodal').setTitle('〃 Component V2 JSON');
  const input = new TextInputBuilder()
    .setCustomId('componentinput')
    .setLabel('Collez le JSON Components V2')
    .setStyle(TextInputStyle.Paragraph)
    .setPlaceholder('{"components":[{"type":17,"accent_color":16766720,"components":[...]}]}')
    .setMaxLength(message.MAX_JSON)
    .setRequired(true);
  // Formulaire prerempli : le component actuel s'il existe, sinon un exemple valide a modifier.
  let value = message.COMPONENT_EXAMPLE;
  if (c.message?.kind === 'component') {
    const current = JSON.stringify({ components: c.message.components || [] });
    if (current.length <= message.MAX_JSON) value = current;
  }
  input.setValue(value);
  modal.addComponents(new ActionRowBuilder().addComponents(input));
  await interaction.showModal(modal);
}

async function handleOptionsDm(interaction, client) {
  const userTokens = senders.rawTokens(interaction.user.id);
  if (userTokens.length === 0) {
    return interaction.reply({
      content: '***Veuillez ajouter un token avant de choisir les membres.***',
      flags: flags_plain,
    });
  }

  const blocks = [
    tb('## 〃 Options de DM'),
    tb(
      "*Choisissez comment récupérer les membres à qui envoyer des messages :*\n\n**Options disponibles :**\n**Membres en ligne :** récupère uniquement les membres actuellement connectés.\n**Tous les membres :** récupère tous les membres du serveur (en ligne et hors ligne)."
    ),
    row(
      button('online_members', 'Membres en ligne', ButtonStyle.Primary),
      button('all_members', 'Tous les membres', ButtonStyle.Primary)
    ),
    tb(`-# ${FOOTER}`),
  ];
  await interaction.reply({ components: [panel(blocks)], flags: flags_ephemeral });
}

async function handleStartDmall(interaction, client) {
  const userId = interaction.user.id;
  const p = prefix();

  // Acquittement immediat : le token d'interaction expire au bout de 3 s.
  try {
    await interaction.reply({
      components: [panel([tb('***〃 Vérification de la configuration...***')])],
      flags: flags_ephemeral,
    });
  } catch (err) {
    console.error('Interaction DMall expirée avant acquittement:', err.message);
    return;
  }

  const c = configOf(userId);
  const tokens = senders.rawTokens(userId);
  const doc = c.message;
  const members = c.members || [];

  const errors = [];
  if (!message.valid(doc)) errors.push(`Message: ${doc ? 'invalide' : 'aucun message défini'}`);
  if (!tokens.length) errors.push('Tokens: aucun token');
  if (!members.length) errors.push('Membres: aucun membre');
  if (errors.length) {
    return interaction
      .editReply({ components: [panel([tb('## ***Config incomplète :***\n' + errors.join('\n'))], red)] })
      .catch(() => {});
  }

  // Les membres .dm off sont exclus avant le comptage (pas comptes comme non traites).
  const targets = members.filter((id) => !optout.isOptedOut(id));

  const state = beginRun(userId);
  if (!state) {
    return interaction
      .editReply({
        components: [panel([tb(`***Un DMall est déjà en cours.***\nUtilisez \`${p}stop\` pour l'arrêter.`)])],
      })
      .catch(() => {});
  }

  let timer = null;
  try {
    await interaction
      .editReply({
        components: [panel([tb('***〃 DMall en cours...***\nLe panneau de progression est envoyé ci-dessous.')], gold)],
      })
      .catch(() => {});

    let progressMsg = null;
    try {
      progressMsg = await interaction.channel.send({
        components: [dmall.progressPanel(dmall.emptyStats(targets.length), FOOTER)],
        flags: flags_v2,
      });
    } catch (err) {
      console.error("Impossible d'envoyer la progression:", err.message);
    }

    let latest = dmall.emptyStats(targets.length);
    let editing = false;
    const rerender = async () => {
      if (!progressMsg || editing) return;
      editing = true;
      try {
        await progressMsg.edit({ components: [dmall.progressPanel(latest, FOOTER)] });
      } catch {} finally {
        editing = false;
      }
    };

    const interval = dmall.progressInterval;
    timer = setInterval(rerender, interval);
    if (timer.unref) timer.unref();

    const result = await dmall.run({
      userId,
      doc,
      members: targets,
      state,
      onTick: (stats) => {
        latest = stats;
      },
    });

    clearInterval(timer);
    timer = null;

    if (result.error) {
      if (progressMsg) await progressMsg.edit({ components: [dmall.errorPanel(result.error, FOOTER)] }).catch(() => {});
      return;
    }

    if (progressMsg) await progressMsg.edit({ components: [dmall.resultPanel(result, FOOTER)] }).catch(() => {});
    try {
      const firstGuild = c.guilds.values().next().value;
      memberStats.record(userId, {
        at: Date.now(),
        server: firstGuild?.name || 'Serveur',
        sent: result.sent,
        failed: result.failed,
        stopped: !!result.aborted,
      });
    } catch {}

    // Configuration temporaire nettoyee apres l'envoi (tokens conserves), comme le Multibot d'origine.
    c.message = null;
    c.members = [];
    c.guilds.clear();
    c.selBots = [];
    c.fetchType = '';
    await updateMsg(interaction, client);
  } catch (err) {
    if (timer) clearInterval(timer);
    console.error('Erreur DMall:', err);
    await interaction
      .editReply({ components: [panel([tb('## ***〃 Erreur***\n' + err.message)], red)] })
      .catch(() => {});
  } finally {
    if (timer) clearInterval(timer);
    endRun(userId, state);
  }
}

async function handleBotSelection(interaction, client) {
  const tokens = senders.rawTokens(interaction.user.id);
  const infos = senders.list(interaction.user.id);
  const options = [];
  for (let i = 0; i < tokens.length && options.length < 25; i++) {
    const info = infos[i];
    if (!info) continue;
    options.push({ label: cut(info.name || 'bot', 100), value: String(i), description: 'Bot Discord' });
  }

  if (options.length === 0) {
    return interaction.reply({
      components: [panel([tb('## Aucun bot valide trouvé, réajoutez vos tokens.')], red)],
      flags: flags_ephemeral,
    });
  }

  const type = interaction.customId === 'online_members' ? 'en ligne' : 'tous';
  const blocks = [
    tb(`## 〃 Sélectionnez un bot pour continuer\n*Type de membres :* \`${type}\``),
    row(sel({ customId: `select_bot_${interaction.customId}`, placeholder: 'Sélectionnez le bot', options })),
  ];
  await interaction.reply({ components: [panel(blocks)], flags: flags_ephemeral });
}

// ----- Menus -----

function hasIntent(client, bit) {
  try {
    return Boolean(client.options?.intents?.has?.(bit));
  } catch {
    return false;
  }
}

// Repli REST : fonctionne meme sans les intents GuildMembers / Presence.
async function restMembers(client, guildId) {
  const members = new Map();
  let after = '0';
  for (let page = 0; page < 100; page++) {
    const list = await client.rest.get(Routes.guildMembers(guildId), {
      query: new URLSearchParams({ limit: '1000', after }),
    });
    if (!Array.isArray(list) || list.length === 0) break;
    for (const m of list) {
      if (m?.user?.id && !m.user.bot) members.set(m.user.id, m);
    }
    const last = list[list.length - 1]?.user?.id;
    if (list.length < 1000 || !last || last === after) break;
    after = last;
  }
  return members;
}

async function getMembers(client, guild) {
  const canMembers = hasIntent(client, GatewayIntentBits.GuildMembers);
  const canPresence = hasIntent(client, GatewayIntentBits.GuildPresences);

  if (canMembers) {
    await guild.members.fetch({ withPresences: canPresence });
    return { members: guild.members.cache, onlineCapable: canPresence, source: 'gateway' };
  }
  return { members: await restMembers(client, guild.id), onlineCapable: false, source: 'rest' };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Attend qu'un bot emetteur finisse sa connexion (max 15 s) au lieu de l'ignorer.
async function waitSender(userId, token, timeoutMs = 15000) {
  const info = () => {
    const tokens = senders.rawTokens(userId);
    const idx = tokens.indexOf(token);
    return idx >= 0 ? senders.list(userId)[idx] : null;
  };
  let cur = info();
  if (!cur || cur.state === 'online' || cur.state === 'error') return cur;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(250);
    cur = info();
    if (!cur || cur.state === 'online' || cur.state === 'error') return cur;
  }
  return cur;
}

async function handleSelectBot(interaction, client) {
  try {
    await interaction.deferUpdate();
    const fetchType = String(interaction.customId).replace('select_bot_', '');
    const c = configOf(interaction.user.id);
    const userTokens = senders.rawTokens(interaction.user.id);
    const picked = [];
    for (const raw of interaction.values || []) {
      const idx = Number(raw);
      if (Number.isInteger(idx) && idx >= 0 && idx < userTokens.length) picked.push(userTokens[idx]);
    }
    c.selBots = picked;
    c.fetchType = fetchType;

    let allGuilds = [];
    for (const token of picked) {
      const info = await waitSender(interaction.user.id, token);
      const tempClient = info?.client;
      if (!tempClient || info.state !== 'online') continue;

      // Cache du bot d'abord (guildes completes avec le nombre de membres), sinon liste Discord.
      let guilds = tempClient.guilds.cache;
      if (!guilds || !guilds.size) guilds = await tempClient.guilds.fetch().catch(() => guilds);
      const botIdx = picked.indexOf(token);
      const botGuilds = [...(guilds?.values?.() || [])].map((guild) => ({
        label: cut(`${guild.name} (${tempClient.user?.username || info.name || 'bot'})`),
        value: `${botIdx}|${guild.id}`,
        description: cut(`${guild.memberCount ?? guild.approximateMemberCount ?? '?'} membres`),
      }));
      allGuilds = [...allGuilds, ...botGuilds];
    }

    if (allGuilds.length === 0) {
      return interaction.editReply({
        components: [panel([tb('## Aucun serveur trouvé pour les bots sélectionnés.')], red)],
      });
    }

    const trimmed = allGuilds.slice(0, 25);
    const blocks = [
      tb(
        `## 〃 Sélectionnez les serveurs pour continuer\n*Type :* \`${fetchType === 'online_members' ? 'membres en ligne' : 'tous les membres'}\`` +
          (allGuilds.length > 25 ? `\n-# ${allGuilds.length} serveurs, 25 affichés — relancez avec moins de bots si besoin.` : '')
      ),
      row(
        sel({
          customId: 'select_guilds',
          placeholder: 'Sélectionnez les serveurs',
          minValues: 1,
          maxValues: Math.min(trimmed.length, 25),
          options: trimmed,
        })
      ),
    ];
    await interaction.editReply({ components: [panel(blocks, gold)] });
  } catch (err) {
    console.error('Erreur select bot:', err);
    await interaction
      .editReply({ components: [panel([tb('## Une erreur est survenue.')], red)] })
      .catch(() => {});
  }
}

async function handleSelectGuilds(interaction, client) {
  try {
    await interaction.deferUpdate();
    const pairs = interaction.values || [];
    const uid = interaction.user.id;
    const c = configOf(uid);
    const type = c.fetchType;
    const picked = c.selBots;
    const userTokens = senders.rawTokens(uid);
    const infos = senders.list(uid);

    let ok = 0;
    let errors = 0;
    let lastError = '';
    let restFallback = 0;
    let onlineLost = 0;

    for (const pair of pairs) {
      const [idxRaw, gid] = pair.split('|');
      const token = picked[Number(idxRaw)];
      if (!token || !gid) {
        errors++;
        lastError = 'sélection invalide';
        continue;
      }
      const idx = userTokens.indexOf(token);
      const info = idx >= 0 ? infos[idx] : null;
      const bot = info?.client;
      if (!bot) {
        errors++;
        lastError = 'bot hors ligne';
        continue;
      }
      try {
        const guild = await bot.guilds.fetch(gid);
        if (!guild) throw new Error('serveur introuvable');
        const fetched = await getMembers(bot, guild);
        if (fetched.source === 'rest') restFallback++;
        if (type === 'online_members' && !fetched.onlineCapable) onlineLost++;

        const filtered = [...fetched.members.values()].filter((m) => {
          const user = m.user ?? m;
          if (user.bot) return false;
          if (type === 'online_members' && fetched.onlineCapable) return m.presence?.status === 'online';
          return true;
        });
        const newIds = filtered.map((m) => m.user?.id ?? m.id).filter(Boolean);
        c.guilds.set(gid, { ids: newIds, token, name: guild.name, memberCount: newIds.length });
        ok++;
      } catch (err) {
        errors++;
        lastError = err.message;
        console.error(`Erreur fetch guild ${gid}:`, err.message);
      }
    }

    const ids = new Set();
    for (const g of c.guilds.values()) for (const id of g.ids || []) ids.add(id);
    c.members = [...ids];
    await updateMsg(interaction, client);

    const notes = [];
    if (restFallback) notes.push(`\`${restFallback}\` serveur(s) via REST (intents membres absents)`);
    if (onlineLost) notes.push(`Presence désactivée : filtre "en ligne" ignoré sur \`${onlineLost}\` serveur(s)`);

    const summary =
      `## ***Membres ${type === 'online_members' ? 'en ligne ' : ''}récupérés***\n` +
      `**Total ciblé** : \`${c.members.length}\`\n` +
      `**Serveurs traités** : \`${ok}\`` +
      (errors ? `\n**Serveurs en erreur** : \`${errors}\`${lastError ? ` *(${cut(lastError, 80)})*` : ''}` : '') +
      (notes.length ? `\n${notes.join('\n')}` : '');

    await interaction.editReply({ components: [panel([tb(summary)], errors && !ok ? red : gold)] });
  } catch (err) {
    console.error('Erreur select guilds:', err);
    await interaction.editReply({ components: [panel([tb('## Une erreur est survenue.')], red)] }).catch(() => {});
  }
}

// ----- Formulaires -----

async function handleTokensModal(interaction, client) {
  await interaction.reply({ components: [embed.tokenCheck()], flags: flags_ephemeral });

  const list = interaction.fields.getTextInputValue('tokensinput').split(/\s+/).filter(Boolean);
  const result = await verifyAll(list, interaction.user.id);
  await updateMsg(interaction, client);

  await interaction
    .editReply({ components: [embed.tokenResult(result.valid, result.invalid, result.total, FOOTER)] })
    .catch(() => {});
}

async function handleMessageModal(interaction, client) {
  try {
    await interaction.deferReply({ flags: flags_plain });

    const text = interaction.fields.getTextInputValue('messageinput');
    if (!text || !text.trim()) return interaction.editReply({ content: 'Erreur: Message vide' });
    if (text.length > 2000) return interaction.editReply({ content: 'Erreur: Dépasse la limite (2000 caractères max)' });

    const c = configOf(interaction.user.id);
    c.message = { kind: 'text', text, embeds: [], components: [] };
    await updateMsg(interaction, client);
    await interaction.editReply({ content: '***〃 Message défini avec succès.***' });
  } catch (err) {
    console.error('Erreur modal message:', err);
    await interaction.editReply({ content: 'Erreur.' }).catch(() => {});
  }
}

async function handleEmbedModal(interaction, client) {
  const raw = interaction.fields.getTextInputValue('embedinput');
  const parsed = message.parseEmbed(raw);
  if (parsed.error) {
    const err = /^Embed vide/i.test(parsed.error)
      ? 'Embed vide.'
      : /10 maximum/i.test(parsed.error)
        ? 'Embeds invalides (10 maximum).'
        : parsed.error;
    return interaction.reply({ content: err, flags: flags_plain });
  }

  await interaction.deferReply({ flags: flags_plain });
  const c = configOf(interaction.user.id);
  c.message = parsed.doc;
  await updateMsg(interaction, client);
  await interaction.editReply({ content: '***〃 Embed défini avec succès.***' });
}

async function handleComponentModal(interaction, client) {
  const raw = interaction.fields.getTextInputValue('componentinput');
  const parsed = message.parseComponent(raw);
  if (parsed.error) return interaction.reply({ content: parsed.error, flags: flags_plain });

  await interaction.deferReply({ flags: flags_plain });
  const c = configOf(interaction.user.id);
  c.message = parsed.doc;
  await updateMsg(interaction, client);
  await interaction.editReply({
    content: '***〃 Component défini avec succès.*** *(content/embeds ignorés, incompatibles V2)*',
  });
}

// ----- Commandes .stop / .reset -----

async function stopCommand(message) {
  const ok = stopRun(message.author.id);
  await message
    .reply(
      ok
        ? "***Arrêt demandé : le DMall en cours va s'interrompre après les envois en attente.***"
        : 'Aucun DMall en cours pour vous.'
    )
    .catch(() => {});
}

async function resetCommand(message) {
  const c = configOf(message.author.id);
  c.message = null;
  c.members = [];
  c.guilds.clear();
  c.selBots = [];
  c.fetchType = '';
  await message
    .reply('***Configuration réinitialisée*** *(tokens et bots enregistrés conservés).*')
    .catch(() => {});
}

// ----- Repartition des interactions -----

const BUTTONS = {
  addtokens: handleAddTokens,
  tokenform: handleTokenForm,
  tokenfile: handleTokenFile,
  setmessage: handleSetMessage,
  writemessage: handleWriteMessage,
  writeembed: handleWriteEmbed,
  writecomponent: handleWriteComponent,
  optionsdm: handleOptionsDm,
  startdmall: handleStartDmall,
  online_members: handleBotSelection,
  all_members: handleBotSelection,
};

const MAIN_PANEL_BUTTONS = new Set(['addtokens', 'setmessage', 'optionsdm', 'startdmall']);

const MODALS = {
  tokensmodal: handleTokensModal,
  messagemodal: handleMessageModal,
  embedmodal: handleEmbedModal,
  componentmodal: handleComponentModal,
};

async function onInteraction(interaction, client) {
  const id = interaction.customId || '';
  try {
    if (interaction.isButton()) {
      if (MAIN_PANEL_BUTTONS.has(id)) {
        const owner = panelOwners.get(interaction.message?.id);
        if (owner && owner !== interaction.user.id) {
          return interaction
            .reply({
              content: `Ce panneau appartient à un autre membre. Ouvre le tien avec \`${prefix()}dmall\`.`,
              flags: flags_plain,
            })
            .catch(() => {});
        }
      }
      const fn = BUTTONS[id];
      if (fn) return await fn(interaction, client);
    }

    if (interaction.isStringSelectMenu()) {
      if (id.startsWith('select_bot_')) return await handleSelectBot(interaction, client);
      if (id === 'select_guilds') return await handleSelectGuilds(interaction, client);
    }

    if (interaction.isModalSubmit()) {
      const fn = MODALS[id];
      if (fn) return await fn(interaction, client);
    }
  } catch (err) {
    console.error('Erreur interaction:', err);
    try {
      if (interaction.isRepliable() && !interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: `Erreur: ${err.message}`, flags: flags_plain });
      } else if (interaction.isRepliable() && !interaction.replied) {
        await interaction.editReply({ content: `Erreur: ${err.message}` });
      }
    } catch {}
  }
}

module.exports = {
  FOOTER,
  configOf,
  configs,
  panelOwners,
  runs,
  canUse,
  prefix,
  cut,
  openPanel,
  findPanel,
  updateMsg,
  verify,
  verifyAll,
  handleAddTokens,
  handleTokenForm,
  handleTokenFile,
  handleSetMessage,
  handleWriteMessage,
  handleWriteEmbed,
  handleWriteComponent,
  handleOptionsDm,
  handleStartDmall,
  handleBotSelection,
  handleSelectBot,
  handleSelectGuilds,
  handleTokensModal,
  handleMessageModal,
  handleEmbedModal,
  handleComponentModal,
  stopCommand,
  resetCommand,
  beginRun,
  endRun,
  stopRun,
  isRunning,
  onInteraction,
};
