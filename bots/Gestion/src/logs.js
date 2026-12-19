const store = require('./store');
const { td, sep, V2, ContainerBuilder } = require('./ui');

const COLORS = { blue: 0x5865F2, green: 0x57F287, red: 0xED4245, yellow: 0xFEE75C, gray: 0x99AAB5 };

function card(title, body, color = COLORS.blue) {
  const c = new ContainerBuilder().setAccentColor(color);
  c.addTextDisplayComponents(td(`## ${title}`)).addSeparatorComponents(sep()).addTextDisplayComponents(td(String(body || '')));
  return { components: [c], flags: V2 };
}

function logChannel(guild) {
  const id = store.peek(guild.id, 'logs')?.channelId;
  if (!id) return null;
  return guild.channels.cache.get(id) || null;
}

async function sendLog(guild, title, body, color = COLORS.blue) {
  if (!guild) return;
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
  if (guild) await sendLog(guild, title, body, color);
}

async function memberLeave(member) {
  if (!member?.guild) return;
  await sendLog(
    member.guild,
    'Membre parti',
    `**Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n**ID :** \`${member.id}\`\n**Membres restants :** ${member.guild.memberCount}`,
    COLORS.gray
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
    COLORS.red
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
    COLORS.yellow
  );
}

module.exports = { COLORS, card, sendLog, addModLog, getModLogs, record, memberLeave, messageDelete, messageUpdate };
