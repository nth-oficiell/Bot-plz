const store = require('./store');
const { td, sep, V2, GRAY, ContainerBuilder } = require('./ui');

const COLORS = { blue: GRAY, green: GRAY, red: GRAY, yellow: GRAY, gray: GRAY, dark: 0x4E5058, light: 0x99AAB5 };
const EVENT_DEFAULTS = { messages: true, moderation: true, members: true };

function card(title, body, color = COLORS.gray) {
  const c = new ContainerBuilder().setAccentColor(color);
  c.addTextDisplayComponents(td(`## ${title}`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(String(body || '')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# NexStudio • Gestion V4 • Logs'));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

function getConfig(guildId) {
  const raw = store.peek(guildId, 'logs') || {};
  return { channelId: raw.channelId || null, events: { ...EVENT_DEFAULTS, ...(raw.events || {}) } };
}

function setConfig(guildId, patch) {
  const cur = getConfig(guildId);
  const next = { channelId: patch.channelId !== undefined ? patch.channelId : cur.channelId, events: { ...cur.events, ...(patch.events || {}) } };
  store.set(guildId, 'logs', next);
  return next;
}

function logChannel(guild) {
  const { channelId } = getConfig(guild.id);
  if (!channelId) return null;
  return guild.channels.cache.get(channelId) || null;
}

async function sendLog(guild, title, body, color = COLORS.gray, category = 'moderation') {
  if (!guild) return;
  if (getConfig(guild.id).events[category] === false) return;
  const ch = logChannel(guild);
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
  if (guild) await sendLog(guild, title, body, color, 'moderation');
}

async function memberJoin(member) {
  if (!member?.guild) return;
  await sendLog(
    member.guild,
    'Membre arrivé',
    `**Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n**ID :** \`${member.id}\`\n**Compte créé :** <t:${Math.floor((member.user?.createdTimestamp || Date.now()) / 1000)}:R>`,
    COLORS.green,
    'members'
  );
}

async function memberLeave(member) {
  if (!member?.guild) return;
  await sendLog(
    member.guild,
    'Membre parti',
    `**Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n**ID :** \`${member.id}\`\n**Membres restants :** ${member.guild.memberCount}`,
    COLORS.gray,
    'members'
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
    'messages'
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
    'messages'
  );
}

module.exports = { COLORS, EVENT_DEFAULTS, card, getConfig, setConfig, sendLog, addModLog, getModLogs, record, memberJoin, memberLeave, messageDelete, messageUpdate };
