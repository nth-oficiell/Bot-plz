const store = require('./store');
const logs = require('./logs');

const KEY = 'reactionroles';

function entries(guildId) {
  const raw = store.peek(guildId, KEY);
  return Array.isArray(raw?.entries) ? raw.entries : [];
}

function save(guildId, list) {
  store.set(guildId, KEY, { entries: list });
}

function parseEmoji(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (m) return { raw: s, id: m[3], name: m[2], animated: !!m[1] };
  if (/^\d{17,20}$/.test(s)) return { raw: s, id: s, name: null };
  if (/\p{Extended_Pictographic}/u.test(s)) return { raw: s, id: null, name: s };
  return null;
}

function matches(reaction, entry) {
  if (entry.emojiId) return reaction.emoji?.id === entry.emojiId;
  return reaction.emoji?.name === entry.emojiName;
}

async function add(guild, { channel, messageId, emoji, role, by }) {
  const parsed = parseEmoji(emoji);
  if (!parsed) throw new Error('Emoji invalide. Utilise un emoji Unicode ou `<:nom:id>`.');
  if (!role || role.id === guild.id || role.managed || !role.editable) throw new Error('Rôle invalide ou au-dessus de mon rôle le plus haut.');
  const msg = await channel.messages.fetch(messageId).catch(() => null);
  if (!msg) throw new Error('Message introuvable dans ce salon.');
  const list = entries(guild.id);
  if (list.some(e => e.messageId === messageId && (parsed.id ? e.emojiId === parsed.id : e.emojiName === parsed.name))) {
    throw new Error('Ce message a déjà un rôle pour cet emoji.');
  }
  await msg.react(parsed.raw).catch(() => { throw new Error('Impossible d\'ajouter la réaction (emoji inconnu du serveur ?).'); });
  const entry = { messageId, channelId: channel.id, emoji: parsed.raw, emojiId: parsed.id, emojiName: parsed.name, roleId: role.id, createdBy: by || null, createdAt: Date.now() };
  list.push(entry);
  save(guild.id, list);
  return entry;
}

async function remove(guild, messageId, emojiRaw) {
  const parsed = parseEmoji(emojiRaw);
  const list = entries(guild.id);
  const idx = list.findIndex(e => e.messageId === messageId && (!parsed || (parsed.id ? e.emojiId === parsed.id : e.emojiName === parsed.name)));
  if (idx === -1) return null;
  const [entry] = list.splice(idx, 1);
  save(guild.id, list);
  const ch = guild.channels.cache.get(entry.channelId);
  if (ch?.isTextBased()) {
    const msg = await ch.messages.fetch(entry.messageId).catch(() => null);
    const reaction = msg?.reactions?.cache?.find(r => matches(r, entry));
    if (reaction) await reaction.users.remove(guild.client.user.id).catch(() => {});
  }
  return entry;
}

function clear(guildId) {
  const count = entries(guildId).length;
  save(guildId, []);
  return count;
}

async function onReaction(reaction, user, added) {
  if (!user || user.bot) return;
  if (reaction.partial) await reaction.fetch().catch(() => {});
  const message = reaction.message;
  const guild = message.guild || (message.channel?.guild);
  if (!guild) return;
  const list = entries(guild.id);
  const matching = list.filter(e => e.messageId === message.id && matches(reaction, e));
  if (!matching.length) return;
  const member = await guild.members.fetch(user.id).catch(() => null);
  if (!member) return;
  for (const entry of matching) {
    const role = guild.roles.cache.get(entry.roleId);
    if (!role || role.managed || !role.editable) continue;
    if (added) {
      if (!member.roles.cache.has(role.id)) await member.roles.add(role, 'Rôle par réaction').catch(() => {});
    } else if (member.roles.cache.has(role.id)) {
      await member.roles.remove(role, 'Rôle par réaction').catch(() => {});
    }
  }
}

module.exports = { KEY, entries, save, parseEmoji, matches, add, remove, clear, onReaction };
