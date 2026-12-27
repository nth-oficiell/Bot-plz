const store = require('./store');
const { td, cut, sep, V2, ContainerBuilder } = require('./ui');

// Types de salons de logs configurables (commandes de la catégorie Logs)
const TYPES = {
  modlog: 'logs modération',
  messagelog: 'logs messages',
  raidlog: 'logs raid',
  boostlog: 'logs boost',
  ticketlog: 'logs tickets',
  embedlog: 'logs embeds',
  alerteperm: "salon d'alerte",
  suggestions: 'salon suggestions',
  joinlog: 'logs arrivées et départs',
  voicelog: 'logs vocal',
  rolelog: 'logs rôles',
  channellog: 'logs salons',
  memberlog: 'logs membres (pseudos, profils)',
  invitelog: 'logs invitations',
  serverlog: 'logs serveur',
};
const COLORS = {};

function card(title, body) {
  const c = new ContainerBuilder();
  c.addTextDisplayComponents(td(`## ${require('./icons')(title)}`)).addSeparatorComponents(sep()).addTextDisplayComponents(td(cut(body || '', 3900 - String(title).length)));
  return { components: [c], flags: V2 };
}

const getChannelId = (guildId, type) => store.peek(guildId, 'logchannels')?.[type] || null;
function setChannelId(guildId, type, channelId) {
  const cur = store.peek(guildId, 'logchannels') || {};
  store.set(guildId, 'logchannels', { ...cur, [type]: channelId });
}

function logChannel(guild, type) {
  const id = (type && getChannelId(guild.id, type)) || store.peek(guild.id, 'logs')?.channelId;
  if (!id) return null;
  return guild.channels.cache.get(id) || null;
}

async function sendLog(guild, title, body, _color, type = 'modlog') {
  if (!guild) return;
  const ch = logChannel(guild, type);
  if (!ch || !ch.isTextBased()) return;
  await ch.send({ ...card(title, body), allowedMentions: { parse: [] } }).catch(() => {});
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
  const title = entry.title || `Modération : ${entry.type}`;
  const body = entry.body || [
    `**Action :** ${entry.type}`,
    entry.userId ? `**Membre :** <@${entry.userId}> (\`${entry.userId}\`)` : null,
    entry.moderatorId ? `**Modérateur :** <@${entry.moderatorId}>` : null,
    `**Raison :** ${entry.reason || 'Aucune raison fournie.'}`
  ].filter(Boolean).join('\n');
  if (guild) addModLog(guild.id, { type: entry.type, userId: entry.userId || null, moderatorId: entry.moderatorId || null, reason: entry.reason || '' });
  if (guild) await sendLog(guild, title, body, null, entry.logType || 'modlog');
}

async function memberLeave(member) {
  if (!member?.guild) return;
  await sendLog(
    member.guild,
    'Membre parti',
    `**Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n**ID :** \`${member.id}\`\n**Membres restants :** ${member.guild.memberCount}`,
    null,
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
    null,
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
    null,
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
    null,
    'boostlog'
  );
}

module.exports = { TYPES, COLORS, card, sendLog, getChannelId, setChannelId, addModLog, getModLogs, record, memberLeave, messageDelete, messageUpdate, boostChange };
