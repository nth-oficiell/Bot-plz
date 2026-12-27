const store = require('./store');
const { td, sep, V2, ContainerBuilder } = require('./ui');

// Messages sans couleur : les noms restent pour les appels existants.
const COLORS = { blue: null, green: null, red: null, yellow: null, gray: null, dark: null, light: null };
const EVENT_DEFAULTS = { messages: true, moderation: true, members: true };
// Types de salons de logs configurables (commandes de la categorie Logs)
const TYPES = {
  modlog: 'logs modération',
  messagelog: 'logs messages',
  raidlog: 'logs raid',
  boostlog: 'logs boost',
  ticketlog: 'logs tickets',
  embedlog: 'logs embeds',
  alerteperm: "salon d'alerte",
  suggestions: 'salon suggestions',
};
const TYPE_CATEGORY = {
  modlog: 'moderation', raidlog: 'moderation', boostlog: 'moderation', ticketlog: 'moderation',
  alerteperm: 'moderation', suggestions: 'moderation', messagelog: 'messages', embedlog: 'messages',
  messages: 'messages', moderation: 'moderation', members: 'members',
};

function card(title, body, color = COLORS.gray) {
  const c = new ContainerBuilder();
  if (color != null) c.setAccentColor(color);
  c.addTextDisplayComponents(td(`## ${title}`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(String(body || '')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# © Glow Bots'));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

function getConfig(guildId) {
  const raw = store.peek(guildId, 'logs') || {};
  return {
    channelId: raw.channelId || null,
    typeChannels: { ...(raw.typeChannels || {}) },
    events: { ...EVENT_DEFAULTS, ...(raw.events || {}) },
  };
}

function setConfig(guildId, patch) {
  const cur = getConfig(guildId);
  const next = {
    channelId: patch.channelId !== undefined ? patch.channelId : cur.channelId,
    typeChannels: { ...cur.typeChannels, ...(patch.typeChannels || {}) },
    events: { ...cur.events, ...(patch.events || {}) },
  };
  store.set(guildId, 'logs', next);
  return next;
}

const getChannelId = (guildId, type) => getConfig(guildId).typeChannels[type] || null;
function setChannelId(guildId, type, channelId) {
  const cur = getConfig(guildId);
  cur.typeChannels[type] = channelId || null;
  store.set(guildId, 'logs', cur);
}

function logChannel(guild, type) {
  const cfg = getConfig(guild.id);
  const id = (type && cfg.typeChannels[type]) || cfg.channelId;
  if (!id) return null;
  return guild.channels.cache.get(id) || null;
}

async function sendLog(guild, title, body, color = COLORS.gray, type = 'modlog') {
  if (!guild) return;
  const category = TYPE_CATEGORY[type] || 'moderation';
  if (getConfig(guild.id).events[category] === false) return;
  const ch = logChannel(guild, type);
  if (!ch || !ch.isTextBased()) return;
  await ch.send({ ...card(title, body, color), allowedMentions: { parse: [] } }).catch(() => {});
}

function addModLog(guildId, entry) {
  const cur = store.peek(guildId, 'modlogs') || { entries: [] };
  const entries = Array.isArray(cur.entries) ? cur.entries.slice() : [];
  const item = { id: Math.random().toString(36).slice(2, 8), at: Date.now(), ...entry };
  entries.push(item);
  if (entries.length > 500) entries.splice(0, entries.length - 500);
  store.set(guildId, 'modlogs', { entries });
  return item;
}

function getModLogs(guildId, userId) {
  const cur = store.peek(guildId, 'modlogs') || { entries: [] };
  const entries = Array.isArray(cur.entries) ? cur.entries : [];
  return (userId ? entries.filter(e => e.userId === userId) : entries).slice().reverse();
}

async function record(guild, entry) {
  const color = entry.color || COLORS.yellow;
  const title = entry.title || `Modération : ${entry.type}`;
  const body = entry.body || [
    `**Action :** ${entry.type}`,
    entry.userId ? `**Membre :** <@${entry.userId}> (\`${entry.userId}\`)` : null,
    entry.moderatorId ? `**Modérateur :** <@${entry.moderatorId}>` : null,
    `**Raison :** ${entry.reason || 'Aucune raison fournie.'}`
  ].filter(Boolean).join('\n');
  if (guild) addModLog(guild.id, { type: entry.type, userId: entry.userId || null, moderatorId: entry.moderatorId || null, reason: entry.reason || '' });
  if (guild) await sendLog(guild, title, body, color, entry.logType || 'modlog');
}

async function memberJoin(member) {
  if (!member?.guild) return;
  await sendLog(
    member.guild,
    'Membre arrivé',
    `**Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n**ID :** \`${member.id}\`\n**Compte créé :** <t:${Math.floor((member.user?.createdTimestamp || Date.now()) / 1000)}:R>`,
    COLORS.green,
    'modlog'
  );
}

async function memberLeave(member) {
  if (!member?.guild) return;
  await sendLog(
    member.guild,
    'Membre parti',
    `**Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n**ID :** \`${member.id}\`\n**Membres restants :** ${member.guild.memberCount}`,
    COLORS.gray,
    'modlog'
  );
}

async function messageDelete(message) {
  if (!message?.guild || message.author?.bot) return;
  const content = (message.content || '').trim();
  const attachments = message.attachments?.size || 0;
  if (!content && !attachments) return;
  await sendLog(
    message.guild,
    'Message supprimé',
    `**Auteur :** ${message.author ? `<@${message.author.id}> (\`${message.author.tag}\`)` : 'inconnu'}\n**Salon :** <#${message.channelId}>\n**Contenu :** ${content ? content.slice(0, 700) : '*Aucun texte*'}${attachments ? `\n**Pièces jointes :** ${attachments}` : ''}`,
    COLORS.red,
    'messagelog'
  );
}

async function messageUpdate(oldMessage, newMessage) {
  if (!newMessage?.guild || newMessage.author?.bot) return;
  const before = (oldMessage?.content || '').trim();
  const after = (newMessage.content || '').trim();
  if (before === after) return;
  await sendLog(
    newMessage.guild,
    'Message modifié',
    `**Auteur :** <@${newMessage.author.id}> (\`${newMessage.author.tag}\`)\n**Salon :** <#${newMessage.channelId}>\n**Avant :** ${before ? before.slice(0, 400) : '*Aucun texte*'}\n**Après :** ${after ? after.slice(0, 400) : '*Aucun texte*'}`,
    COLORS.yellow,
    'messagelog'
  );
}

async function boostChange(oldMember, newMember) {
  if (!newMember?.guild) return;
  const was = !!oldMember?.premiumSinceTimestamp;
  const is = !!newMember.premiumSinceTimestamp;
  if (was === is) return;
  await sendLog(
    newMember.guild,
    is ? 'Nouveau boost' : 'Boost retiré',
    `**Membre :** <@${newMember.id}> (\`${newMember.user.tag}\`)\n**Boosts du serveur :** ${newMember.guild.premiumSubscriptionCount || 0}`,
    COLORS.gray,
    'boostlog'
  );
}

module.exports = {
  COLORS, EVENT_DEFAULTS, TYPES, TYPE_CATEGORY, card, getConfig, setConfig, getChannelId, setChannelId, sendLog,
  addModLog, getModLogs, record, memberJoin, memberLeave, messageDelete, messageUpdate, boostChange
};
