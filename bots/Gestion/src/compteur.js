const {
  ChannelSelectMenuBuilder, ChannelType, ModalBuilder, LabelBuilder, PermissionFlagsBits,
} = require('discord.js');
const store = require('./store');
const permissions = require('./permissions');
const owners = require('./owners');
const buyers = require('./buyers');
const { fiche, btn, buttons, menu, clean, cut } = require('./kit');
const { ephemeral, short } = require('./ui');

const KEY = 'compteurs';
const MAX = 10;
const INTERVAL_MS = 7 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000; // Discord : 2 renommages par salon toutes les 10 minutes
const renames = new Map();
const TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildCategory];

const list = (guildId) => store.peek(guildId, KEY)?.list || [];
const save = (guildId, items) => store.set(guildId, KEY, { list: items });

function format(text, guild) {
  const members = [...guild.members.cache.values()];
  const voice = [...guild.voiceStates.cache.values()].filter((v) => v.channelId);
  const online = members.filter((m) => m.presence && m.presence.status !== 'offline').length;
  const bots = members.filter((m) => m.user.bot).length;
  const client = guild.client;
  const map = {
    'guild.name': guild.name,
    'guild.id': guild.id,
    'guild.createdat': new Date(guild.createdTimestamp || 0).toLocaleDateString('fr-FR'),
    'guild.createddate': new Date(guild.createdTimestamp || 0).toLocaleString('fr-FR'),
    'bot.channels': client.channels?.cache.size || 0,
    'bot.roles': client.guilds.cache.reduce((n, g) => n + (g.roles?.cache.size || 0), 0),
    'bot.emojis': client.emojis?.cache.size || 0,
    'guild.members': guild.memberCount,
    'guild.bots': bots,
    'guild.human': guild.memberCount - bots,
    'guild.online': online,
    'guild.offline': Math.max(0, guild.memberCount - online),
    'guild.boost': guild.premiumSubscriptionCount || 0,
    'guild.channels': guild.channels.cache.filter((c) => !c.isThread()).size,
    'guild.roles': guild.roles.cache.size - 1,
    'guild.voice': voice.length,
    'guild.stream': voice.filter((v) => v.streaming).length,
    'guild.cam': voice.filter((v) => v.selfVideo).length,
    'guild.mute': voice.filter((v) => v.mute).length,
    'guild.deaf': voice.filter((v) => v.deaf).length,
    'guild.unmute': voice.filter((v) => !v.mute).length,
    'bot.guilds': client.guilds.cache.size,
    'bot.users': client.guilds.cache.reduce((n, g) => n + g.memberCount, 0),
  };
  const random = text.replace(/\(random\.(\d{1,9})\)/gi, (m, n) => String(1 + Math.floor(Math.random() * Math.max(1, Number(n)))));
  return random.replace(/\(([a-z.]+)(?:-(\d{17,20}))?\)/gi, (m, key, id) => {
    const k = key.toLowerCase();
    if (id) return k === 'guild.members' ? String(members.filter((x) => x.roles.cache.has(id)).length) : m;
    return k in map ? String(map[k]) : m;
  });
}

async function loadMembers(guild) {
  if (guild.members.cache.size < guild.memberCount) {
    await guild.members.fetch({ withPresences: true }).catch((e) => console.error('[compteur membres]', e.message));
  }
}

// Renvoie null si tout va bien, sinon la raison de l'échec
async function apply(guild, counter) {
  const channel = guild.channels.cache.get(counter.channelId);
  if (!channel) return 'salon introuvable';
  const name = format(counter.text, guild).trim().slice(0, 100);
  if (!name) return 'le texte est vide';
  if (counter.last === name) return null;
  if (!channel.manageable) return 'il me manque la permission de modifier ce salon';
  const recent = (renames.get(channel.id) || []).filter((t) => Date.now() - t < WINDOW_MS);
  if (recent.length >= 2) return 'limite Discord atteinte, mise à jour au prochain passage';
  renames.set(channel.id, [...recent, Date.now()]);
  try {
    await channel.setName(name, 'Compteur');
  } catch (e) {
    return e.message;
  }
  counter.last = name;
  return null;
}

async function refresh(guild) {
  const items = list(guild.id);
  if (!items.length) return;
  await loadMembers(guild);
  for (const counter of items) await apply(guild, counter);
  // On relit la liste : un compteur a pu être supprimé pendant la mise à jour
  save(guild.id, list(guild.id).map((c) => items.find((i) => i.channelId === c.channelId && i.text === c.text) || c));
}

let timer = null;
function start(client) {
  if (timer) return;
  const run = async () => {
    for (const id of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(id);
      if (guild) await refresh(guild).catch((e) => console.error('[compteur]', e));
    }
  };
  run();
  const mine = timer = setInterval(() => {
    if (!client.token || client.ws?.destroyed) return clearInterval(mine); // bot arrêté ou relancé
    run();
  }, INTERVAL_MS);
}

// ---------- Panneau (+compteur) ----------
const preview = (text) => `« ${clean(text, 100)} »`;
const NONE = { parse: [] };
const view = (p) => ({ ...p, allowedMentions: NONE });

function render(guild) {
  const items = list(guild.id);
  const lines = items.length ? items.map((i) => `<#${i.channelId}> ${preview(i.text)}`).join('\n') : '*aucun compteur*';
  return view(fiche({
    title: 'Compteurs', side: btn('cpt_vars', 'Variables'),
    parts: [
      { text: lines, rows: [items.length ? menu('cpt_pick', 'Choisis le compteur à modifier', items.map((i) =>
        [i.channelId, cut(i.text, 100), `#${guild.channels.cache.get(i.channelId)?.name || 'salon supprimé'}`])) : null] },
    ],
    rows: [buttons(btn('cpt_new', 'Créer', items.length >= MAX), btn('cpt_refresh', 'Mettre à jour', !items.length))],
    foot: 'Les salons sont mis à jour tout seuls toutes les 7 minutes.',
  }));
}

// La page d'un compteur choisi dans le menu.
function counterPage(counter) {
  return view(fiche({
    title: 'Compteur', side: btn('cpt_back', 'Retour'),
    parts: [`**Salon :** <#${counter.channelId}>\n**Texte :** ${preview(counter.text)}`],
    rows: [buttons(btn(`cpt_edit:${counter.channelId}`, 'Modifier'), btn(`cpt_del:${counter.channelId}`, 'Supprimer'))],
  }));
}

const VARIABLES = [
  ['Membres', '`(guild.members)` tous, `(guild.human)` humains, `(guild.bots)` bots\n`(guild.online)` en ligne, `(guild.offline)` hors ligne, `(guild.members-ID)` d’un rôle'],
  ['Vocal', '`(guild.voice)` en vocal, `(guild.stream)` en partage d’écran, `(guild.cam)` caméra\n`(guild.mute)` micro coupé, `(guild.unmute)` micro ouvert, `(guild.deaf)` casque coupé'],
  ['Serveur', '`(guild.name)` nom, `(guild.id)` identifiant, `(guild.createdAt)` création\n`(guild.boost)` boosts, `(guild.channels)` salons, `(guild.roles)` rôles'],
  ['Bot et hasard', '`(bot.guilds)` serveurs, `(bot.users)` membres, `(bot.channels)` salons\n`(bot.roles)` rôles, `(bot.emojis)` émojis, `(random.100)` de 1 à 100'],
];
const varsPage = () => view(fiche({ title: 'Variables des compteurs', side: btn('cpt_back', 'Retour'), parts: VARIABLES.map(([t, text]) => `**${t}**\n${text}`) }));

function builderModal(counter) {
  const select = new ChannelSelectMenuBuilder().setCustomId('salon').setChannelTypes(...TYPES).setRequired(true);
  if (counter) select.setDefaultChannels(counter.channelId);
  const input = short('texte', true, { max: 100, value: counter?.text, placeholder: 'Exemple : Membres : (guild.members)' });
  return new ModalBuilder()
    .setCustomId(counter ? `cpt_modal:${counter.channelId}` : 'cpt_modal')
    .setTitle(counter ? 'Modifier le compteur' : 'Nouveau compteur')
    .addLabelComponents(
      new LabelBuilder().setLabel('Salon').setChannelSelectMenuComponent(select),
      new LabelBuilder().setLabel('Texte').setTextInputComponent(input),
    );
}

const channelExists = (guild, counter) => guild.channels.cache.has(counter.channelId);
const open = (message) => message.channel.send(render(message.guild));

function allowed(i) {
  if (owners.list().includes(i.user.id) || buyers.list().some((b) => b.id === i.user.id)) return true;
  if (i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  const v = permissions.check({ guild: i.guild, member: i.member, user: i.user, channel: i.channel }, 'compteur');
  return v.ok && v.bypass;
}

async function onInteraction(i) {
  if (!allowed(i)) return i.reply(ephemeral("Tu n'as pas la permission de gérer les compteurs."));
  const [action, arg] = i.customId.split(':');
  const items = list(i.guildId);
  const counter = items.find((c) => c.channelId === (action === 'cpt_pick' ? i.values[0] : arg));

  if (action === 'cpt_vars') return i.update(varsPage());
  if (action === 'cpt_new') return i.showModal(builderModal());
  if (action === 'cpt_back') return i.update(render(i.guild));
  if (action === 'cpt_pick') return i.update(counter ? counterPage(counter) : render(i.guild));
  if (action === 'cpt_edit') return counter && channelExists(i.guild, counter) ? i.showModal(builderModal(counter)) : i.update(render(i.guild));
  if (action === 'cpt_del') {
    save(i.guildId, items.filter((c) => c !== counter));
    return i.update(render(i.guild));
  }

  if (action === 'cpt_refresh') {
    await i.deferUpdate();
    await refresh(i.guild);
    return i.editReply(render(i.guild));
  }

  if (action === 'cpt_modal') {
    const channel = i.fields.getSelectedChannels('salon').first();
    const text = i.fields.getTextInputValue('texte').trim();
    if (!channel || !text) return i.reply(ephemeral('Salon ou texte invalide.'));
    // Un compteur déplacé sur un autre salon quitte l'ancien.
    const others = items.filter((c) => c.channelId !== channel.id && c.channelId !== arg);
    if (others.length >= MAX) return i.reply(ephemeral(`Limite de ${MAX} compteurs atteinte.`));
    const next = { channelId: channel.id, text };
    await i.deferUpdate();
    save(i.guildId, [...others, next]);
    await loadMembers(i.guild);
    const error = await apply(i.guild, next);
    save(i.guildId, list(i.guildId));
    await i.editReply(render(i.guild));
    if (error) await i.followUp(ephemeral(`Compteur enregistré, mais salon non renommé : ${error}.`));
  }
}

module.exports = { open, onInteraction, start, refresh, render, builderModal, format };
