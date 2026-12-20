const crypto = require('crypto');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, MessageFlags, PermissionFlagsBits,
} = require('discord.js');
const botconfig = require('./botconfig');
const optout = require('./optout');
const senders = require('./senders');
const { ACCENT, td, sep, ContainerBuilder } = require('./ui');

// Vitesse entre deux MP : 0 = automatique (vitesse autorisee par Discord, le bot attend si Discord demande une pause).
// Le panel permet aussi de choisir un delai fixe : 0,1 s (100 ms), 0,5 s, 1 s, 2, 3, 5, 10, 20, 30 ou 60 secondes.
const SEND_DELAY_MS = 0;
const MIN_DELAY_MS = 100;
const MAX_DELAY_SECONDS = 300;
const DELAYS = [0, 0.1, 0.5, 1, 2, 3, 5, 10, 20, 30, 60];

// pid -> etat du panel
const panels = new Map();

function canUse(message) {
  if (!message.guild || !message.member) return false;
  const cfg = botconfig.get();
  if (cfg.ownerId && message.author.id === cfg.ownerId) return true;
  return message.member.permissions?.has?.(PermissionFlagsBits.ManageGuild) === true;
}

function isOwner(userId) {
  const cfg = botconfig.get();
  return !cfg.ownerId || userId === cfg.ownerId;
}

function memberCount(g) {
  return Number.isFinite(g?.memberCount) ? g.memberCount : (g?.members?.cache?.size || 0);
}

function isAutoDelay(panel) {
  return !(Number(panel.delayMs) > 0);
}

function delaySeconds(panel) {
  return isAutoDelay(panel) ? 0 : Number((Number(panel.delayMs) / 1000).toFixed(3));
}

function fmtSec(sec) {
  return String(Math.round(sec * 10) / 10).replace('.', ',');
}

function delayLabel(panel) {
  if (isAutoDelay(panel)) return 'Automatique (limite Discord)';
  const s = delaySeconds(panel);
  if (s < 1) return `${fmtSec(s)} seconde (${Math.round(s * 1000)} ms)`;
  if (s === 60) return '60 secondes (1 minute)';
  return `${Math.round(s)} seconde${s > 1 ? 's' : ''}`;
}

function delayOptionLabel(sec) {
  if (sec === 0) return 'Automatique (limite Discord)';
  if (sec < 1) return `Toutes les ${fmtSec(sec)} seconde (${Math.round(sec * 1000)} ms)`;
  if (sec === 60) return 'Toutes les 60 secondes (1 min)';
  return `Toutes les ${sec} seconde${sec > 1 ? 's' : ''}`;
}

function statusText(panel) {
  const s = panel.stats;
  const done = s.sent + s.failed;
  if (panel.sending) return `Envoi en cours... ${done}/${s.total} (reussis : ${s.sent} · echoues : ${s.failed})`;
  if (panel.finished) {
    const bits = [`${s.sent} envoye${s.sent > 1 ? 's' : ''}`, `${s.failed} echoue${s.failed > 1 ? 's' : ''}`];
    if (s.closed) bits.push(`dont ${s.closed} MP fermes`);
    if (s.skipped) bits.push(`${s.skipped} exclus ou bots`);
    return `Termine : ${bits.join(' · ')}${panel.stopped ? ' · arrete' : ''}.`;
  }
  if (panel.lastError) return `Erreur : ${panel.lastError}`;
  return 'Pret.';
}

function sendersText(panel) {
  const list = senders.list();
  const online = list.filter(s => s.state === 'online');
  const errors = list.filter(s => s.state === 'error');
  const connecting = list.filter(s => s.state === 'connecting');
  if (!list.length) return 'aucun (ajoute des bots avec leurs tokens)';
  if (!online.length && connecting.length) return 'connexion en cours...';
  if (!online.length) return `${errors.length} hors ligne`;
  const parts = [`${online.length} en ligne`];
  const entry = panel.serverId ? (panel.guilds || []).find(g => g.id === panel.serverId) : null;
  if (entry) parts.push(`${entry.senders.length} sur le serveur choisi`);
  if (errors.length) parts.push(`${errors.length} hors ligne`);
  const names = online.map(s => s.name);
  let txt = parts.join(' · ');
  if (names.length) txt += ` (${names.slice(0, 8).join(', ')}${names.length > 8 ? '…' : ''})`;
  return txt;
}

function renderPayload(panel) {
  const guilds = panel.guilds || [];
  const selected = panel.serverId ? guilds.find(g => g.id === panel.serverId) : null;
  const text = String(panel.text || '');
  const preview = text
    ? text.slice(0, 900) + (text.length > 900 ? '…' : '')
    : '*Aucun texte defini. Clique sur « Modifier le texte ».*';
  const allSenders = senders.list();
  const connecting = allSenders.some(s => s.state === 'connecting');
  const serverLine = selected
    ? selected.name
    : (panel.serverId ? "aucun (le serveur choisi n'est plus disponible)" : 'aucun (choisis dans la liste)');
  const lines = [
    "Envoie un message prive a tous les membres d'un serveur (hors bots), sauf ceux qui ont refuse avec `.dm off`. Les MP sont envoyes par les bots emetteurs ajoutes avec leurs tokens (le bot Dmall n'envoie pas de MP).",
    '',
    `**Serveur :** ${serverLine}`,
    selected ? `**Membres du serveur :** ${memberCount(selected)} membres au total` : null,
    '',
    '**Texte du message :**',
    preview,
    '',
    `**Vitesse entre les DM :** ${delayLabel(panel)}`,
    `**Bots emetteurs :** ${sendersText(panel)}`,
    `**Exclus (.dm off) :** ${optout.count()}`,
    `**Statut :** ${statusText(panel)}`,
    panel.warning ? `-# ${panel.warning}` : null,
    !guilds.length && connecting ? '-# Connexion des bots emetteurs...' : null,
    !allSenders.length && !connecting
      ? (isOwner(panel.userId)
        ? '-# Aucun bot emetteur : clique sur « Bots emetteurs » pour ajouter des bots avec leurs tokens.'
        : "-# Aucun bot emetteur configure. Demande au proprietaire du bot d'ajouter des bots avec leurs tokens.")
      : null,
    allSenders.length && !guilds.length && !connecting ? '-# Aucun serveur disponible pour toi.' : null,
    guilds.length > 25 ? `-# ${guilds.length} serveurs : les 25 plus gros sont dans la liste.` : null,
  ].filter(l => l !== null);

  const c = new ContainerBuilder()
    .setAccentColor(ACCENT)
    .addTextDisplayComponents(td('## Dmall'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(lines.join('\n')))
    .addSeparatorComponents(sep());

  const buttons = [
    new ButtonBuilder()
      .setCustomId(`dm_text:${panel.pid}`)
      .setStyle(ButtonStyle.Secondary)
      .setLabel('Modifier le texte')
      .setDisabled(panel.sending),
  ];
  if (isOwner(panel.userId)) {
    buttons.push(new ButtonBuilder()
      .setCustomId(`dm_senders:${panel.pid}`)
      .setStyle(ButtonStyle.Secondary)
      .setLabel('Bots emetteurs')
      .setDisabled(panel.sending));
  }
  buttons.push(new ButtonBuilder()
    .setCustomId(`dm_start:${panel.pid}`)
    .setStyle(ButtonStyle.Success)
    .setLabel("Lancer l'envoi")
    .setDisabled(panel.sending));
  buttons.push(new ButtonBuilder()
    .setCustomId(`dm_stop:${panel.pid}`)
    .setStyle(ButtonStyle.Danger)
    .setLabel('Arrêter')
    .setDisabled(!panel.sending));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons));

  const curSec = isAutoDelay(panel) ? 0 : delaySeconds(panel);
  const delayOptions = DELAYS.map((sec) => {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel(delayOptionLabel(sec))
      .setValue(sec === 0 ? 'auto' : String(sec));
    if (sec === curSec) opt.setDefault(true);
    return opt;
  });
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`dm_delay:${panel.pid}`)
      .setPlaceholder("Vitesse d'envoi des messages prives")
      .setDisabled(panel.sending)
      .addOptions(delayOptions),
  ));

  const options = guilds.slice(0, 25).map((g) => {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel((g.name || 'Serveur').slice(0, 100))
      .setValue(g.id)
      .setDescription(`${memberCount(g)} membres · ${g.senders.length} bot${g.senders.length > 1 ? 's' : ''} emetteur${g.senders.length > 1 ? 's' : ''}`.slice(0, 100));
    if (g.id === panel.serverId) opt.setDefault(true);
    return opt;
  });
  if (options.length) {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_server:${panel.pid}`)
        .setPlaceholder('Choisir le serveur qui recevra les MP')
        .setDisabled(panel.sending)
        .addOptions(options),
    ));
  } else {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_server:${panel.pid}`)
        .setPlaceholder('Aucun serveur disponible')
        .setDisabled(true)
        .addOptions({ label: 'Aucun serveur', value: 'none' }),
    ));
  }
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td('-# © NexStudio'));

  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

async function editPanel(panel) {
  if (!panel.message) return;
  panel.lastEdit = Date.now();
  try {
    await panel.message.edit(renderPayload(panel));
  } catch {}
}

// Le panel montre uniquement les serveurs ou l'ouvreur peut gerer les messages (ou tous pour le proprietaire du bot).
async function openerCanManage(entry, userId) {
  if (isOwner(userId)) return true;
  if (entry.ownerId && entry.ownerId === userId) return true;
  for (const s of entry.senders) {
    const g = s.client.guilds?.cache?.get(entry.id);
    if (!g) continue;
    let m = g.members?.cache?.get?.(userId);
    if (!m) {
      try { m = await g.members.fetch(userId); } catch { m = null; }
    }
    if (m && !(m instanceof Map) && m.permissions?.has?.(PermissionFlagsBits.ManageGuild) === true) return true;
  }
  return false;
}

async function refreshGuilds(panel) {
  const entries = senders.guildEntries();
  const allowed = await Promise.all(entries.map(async (e) => {
    if (e.id === panel.originGuildId) return e;
    return (await openerCanManage(e, panel.userId)) ? e : null;
  }));
  panel.guilds = allowed.filter(Boolean).sort((a, b) => b.memberCount - a.memberCount);
  if (panel.serverId && !panel.guilds.some(g => g.id === panel.serverId)) panel.serverId = '';
  return panel.guilds;
}

async function openPanel(message, client) {
  if (!canUse(message)) {
    return message.channel.send({
      components: [new ContainerBuilder().setAccentColor(ACCENT)
        .addTextDisplayComponents(td('## Dmall'))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(td('Permission requise : **Gérer le serveur**.'))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(td('-# © NexStudio'))],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    }).catch(() => {});
  }
  const pid = crypto.randomBytes(6).toString('hex');
  const panel = {
    pid,
    client,
    userId: message.author.id,
    channelId: message.channel.id,
    originGuildId: message.guild?.id || '',
    guilds: [],
    message: null,
    text: '',
    serverId: '',
    sending: false,
    stopped: false,
    finished: false,
    lastError: null,
    warning: null,
    stats: { total: 0, sent: 0, failed: 0, closed: 0, skipped: 0 },
    lastEdit: 0,
    delayMs: SEND_DELAY_MS,
    wake: null,
  };
  panels.set(pid, panel);
  if (panels.size > 200) {
    const first = panels.keys().next().value;
    if (first !== pid) panels.delete(first);
  }
  try {
    panel.message = await message.channel.send(renderPayload(panel));
  } catch (e) {
    panels.delete(pid);
    console.error('[dmall] envoi du panel impossible :', e.message);
    return;
  }
  // Charge les bots emetteurs puis la liste des serveurs sans bloquer l'affichage du panel.
  (async () => {
    try { await senders.ensureLoaded(); } catch {}
    if (panels.get(pid) !== panel) return;
    await refreshGuilds(panel).catch(() => {});
    await editPanel(panel);
  })();
  return panel;
}

function sleepPanel(panel, ms) {
  return new Promise((resolve) => {
    let timer = null;
    const done = () => {
      if (timer) clearTimeout(timer);
      if (panel.wake === done) panel.wake = null;
      resolve();
    };
    timer = setTimeout(done, ms);
    if (timer.unref) timer.unref();
    panel.wake = done;
  });
}

// Envoie un MP. En mode automatique, discord.js attend tout seul quand Discord demande une pause (limite de debit).
// Si une erreur 429 remonte quand meme, on attend le delai demande par Discord puis on reessaie (4 essais max).
async function sendDm(user, panel) {
  const payload = { content: panel.text, allowedMentions: { parse: [] } };
  for (let attempt = 0; ; attempt++) {
    try {
      await user.send(payload);
      return;
    } catch (e) {
      const status = Number(e?.status ?? e?.code);
      const rawRetry = Number(e?.retryAfter ?? e?.rawError?.retry_after ?? 0);
      const rateLimited = status === 429 || e?.name === 'RateLimitError' || rawRetry > 0;
      if (!rateLimited || attempt >= 4 || panel.stopped) throw e;
      const waitMs = Math.min(60000, Math.max(1000, Math.ceil(rawRetry > 1000 ? rawRetry : rawRetry * 1000)));
      await sleepPanel(panel, waitMs);
      if (panel.stopped) return;
    }
  }
}

async function launch(panel) {
  panel.sending = true;
  panel.stopped = false;
  panel.finished = false;
  panel.lastError = null;
  panel.warning = null;
  panel.stats = { total: 0, sent: 0, failed: 0, closed: 0, skipped: 0 };
  await editPanel(panel);
  try {
    await senders.ensureLoaded().catch(() => {});
    const entry = (panel.guilds || []).find(g => g.id === panel.serverId) || senders.guildEntry(panel.serverId);
    if (!entry || !entry.senders.length) throw new Error('serveur introuvable (le bot a peut-etre ete retire)');
    // Recupere tous les membres avec chaque bot emetteur present sur le serveur.
    const datasets = [];
    let fetchFailed = 0;
    for (const sn of entry.senders) {
      const g = sn.client.guilds?.cache?.get(panel.serverId);
      if (!g) continue;
      let members;
      try {
        members = await g.members.fetch();
      } catch {
        members = g.members.cache;
        fetchFailed++;
      }
      datasets.push({ sender: sn, members });
    }
    if (!datasets.length) throw new Error('serveur introuvable (le bot a peut-etre ete retire)');
    if (fetchFailed) panel.warning = "Liste des membres incomplete : active l'intent Server Members sur les bots emetteurs pour envoyer a tout le monde.";
    const users = new Map();
    for (const ds of datasets) {
      for (const m of ds.members.values()) {
        if (!m?.user) continue;
        let rec = users.get(m.user.id);
        if (!rec) { rec = { id: m.user.id, bot: !!m.user.bot, options: [] }; users.set(m.user.id, rec); }
        if (!m.user.bot) rec.options.push(m.user);
      }
    }
    const targets = [...users.values()].filter(u => !u.bot && u.options.length && !optout.isOptedOut(u.id));
    panel.stats.total = targets.length;
    panel.stats.skipped = users.size - targets.length;
    await editPanel(panel);
    // Repartit les MP entre les bots emetteurs presents sur le serveur (chacun son tour).
    let turn = 0;
    for (const t of targets) {
      if (panel.stopped) break;
      if (optout.isOptedOut(t.id)) {
        panel.stats.skipped++;
        panel.stats.total = Math.max(0, panel.stats.total - 1);
        continue;
      }
      const pick = t.options[turn % t.options.length];
      turn++;
      try {
        await sendDm(pick, panel);
        panel.stats.sent++;
      } catch (e) {
        panel.stats.failed++;
        if (Number(e?.code) === 50007 || /Cannot send messages to this user/i.test(String(e?.message))) panel.stats.closed++;
      }
      if (Date.now() - panel.lastEdit >= 5000) await editPanel(panel);
      if (panel.stopped) break;
      if (panel.delayMs > 0) await sleepPanel(panel, panel.delayMs);
    }
  } catch (e) {
    panel.lastError = e?.message || 'envoi impossible';
  } finally {
    panel.sending = false;
    panel.finished = true;
    panel.wake = null;
    await editPanel(panel);
  }
}

function ephemeral(content) {
  return { content, flags: MessageFlags.Ephemeral };
}

async function onInteraction(interaction) {
  const id = interaction.customId || '';
  const pid = id.split(':')[1] || '';
  const panel = panels.get(pid);
  if (!panel) {
    return interaction.reply(ephemeral('Ce panel a expire. Relance la commande .dmall.')).catch(() => {});
  }
  if (interaction.user.id !== panel.userId) {
    return interaction.reply(ephemeral("Ce panel n'appartient pas a cet utilisateur.")).catch(() => {});
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_text:')) {
    const value = String(interaction.fields.getTextInputValue('text') || '').trim().slice(0, 2000);
    if (!value) return interaction.reply(ephemeral('Le texte est vide.')).catch(() => {});
    panel.text = value;
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Texte enregistre.')).catch(() => {});
    }
    return editPanel(panel);
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_senders:')) {
    if (!isOwner(panel.userId)) {
      return interaction.reply(ephemeral('Seul le proprietaire du bot peut gerer les bots emetteurs.')).catch(() => {});
    }
    const raw = interaction.fields.getTextInputValue('tokens') || '';
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Bots emetteurs enregistres.')).catch(() => {});
    }
    await senders.setTokens(raw);
    // La liste des serveurs change pour tous les panels ouverts.
    for (const other of panels.values()) {
      await refreshGuilds(other).catch(() => {});
      await editPanel(other);
    }
    return;
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_delay:')) {
    if (panel.sending) return interaction.reply(ephemeral('Un envoi est deja en cours.')).catch(() => {});
    const raw = String(interaction.values?.[0] || 'auto');
    const sec = Number(raw);
    if (raw === 'auto' || raw === '0' || !Number.isFinite(sec) || sec <= 0) {
      panel.delayMs = 0;
    } else {
      const ms = Math.round(sec * 1000);
      panel.delayMs = Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_SECONDS * 1000, ms));
    }
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_server:')) {
    const value = interaction.values?.[0];
    if (value && value !== 'none') {
      if (!(panel.guilds || []).some(g => g.id === value)) {
        return interaction.reply(ephemeral('Ce serveur n\'est plus disponible.')).catch(() => {});
      }
      panel.serverId = value;
    }
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  if (interaction.isButton()) {
    if (id.startsWith('dm_text:')) {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est deja en cours.')).catch(() => {});
      const input = new TextInputBuilder()
        .setCustomId('text')
        .setStyle(TextInputStyle.Paragraph)
        .setLabel('Texte envoye en message prive')
        .setRequired(true)
        .setMaxLength(2000);
      if (panel.text) input.setValue(panel.text);
      const modal = new ModalBuilder()
        .setCustomId(`dm_text:${panel.pid}`)
        .setTitle('Texte du message prive')
        .addLabelComponents(new LabelBuilder().setLabel('Texte envoye en message prive').setTextInputComponent(input));
      return interaction.showModal(modal);
    }
    if (id.startsWith('dm_senders:')) {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est deja en cours.')).catch(() => {});
      if (!isOwner(panel.userId)) {
        return interaction.reply(ephemeral('Seul le proprietaire du bot peut gerer les bots emetteurs.')).catch(() => {});
      }
      const input = new TextInputBuilder()
        .setCustomId('tokens')
        .setStyle(TextInputStyle.Paragraph)
        .setLabel('Tokens des bots (un par ligne)')
        .setRequired(false)
        .setMaxLength(4000)
        .setPlaceholder('Colle ici les tokens des autres bots');
      const current = senders.rawTokens().join('\n');
      if (current && current.length <= 4000) input.setValue(current);
      const modal = new ModalBuilder()
        .setCustomId(`dm_senders:${panel.pid}`)
        .setTitle('Bots emetteurs')
        .addLabelComponents(new LabelBuilder().setLabel('Tokens des autres bots (1 par ligne)').setTextInputComponent(input));
      return interaction.showModal(modal);
    }
    if (id.startsWith('dm_start:')) {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est deja en cours.')).catch(() => {});
      if (!panel.text) return interaction.reply(ephemeral("Modifie d'abord le texte du message.")).catch(() => {});
      if (!panel.serverId) return interaction.reply(ephemeral("Choisis d'abord un serveur dans la liste.")).catch(() => {});
      await interaction.deferUpdate().catch(() => {});
      launch(panel).catch(e => console.error('[dmall]', e));
      return;
    }
    if (id.startsWith('dm_stop:')) {
      if (!panel.sending) return interaction.reply(ephemeral("Aucun envoi n'est en cours.")).catch(() => {});
      panel.stopped = true;
      if (panel.wake) panel.wake();
      return interaction.reply(ephemeral("Arret de l'envoi demande.")).catch(() => {});
    }
  }
}

module.exports = {
  SEND_DELAY_MS, MIN_DELAY_MS, DELAYS, panels, canUse, isOwner, renderPayload, openPanel, launch, editPanel, onInteraction, memberCount,
  refreshGuilds, isAutoDelay, delayLabel, delayOptionLabel, sendDm,
};
