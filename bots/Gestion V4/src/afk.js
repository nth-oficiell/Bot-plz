const store = require('./store');
const settings = require('./settings');
const { payload, COLORS, fmtDuration } = require('./core');

const KEY = 'afk';

function users(guildId) {
  const raw = store.peek(guildId, KEY);
  return raw?.users && typeof raw.users === 'object' ? raw.users : {};
}

function save(guildId, list) {
  const cur = store.peek(guildId, KEY) || {};
  store.set(guildId, KEY, { ...cur, users: list });
}

function autoEnabled(guildId) {
  return store.peek(guildId, KEY)?.auto !== false;
}

function setAuto(guildId, value) {
  const cur = store.peek(guildId, KEY) || {};
  store.set(guildId, KEY, { ...cur, users: users(guildId), auto: !!value });
}

function set(guildId, userId, reason) {
  const list = users(guildId);
  list[userId] = { reason: (reason || 'AFK').slice(0, 200), at: Date.now() };
  save(guildId, list);
}

function remove(guildId, userId) {
  const list = users(guildId);
  if (!list[userId]) return null;
  const old = list[userId];
  delete list[userId];
  save(guildId, list);
  return old;
}

async function onMessage(message) {
  if (!message.guild || message.author?.bot) return;
  const list = users(message.guild.id);
  if (!Object.keys(list).length) return;
  const self = list[message.author.id];
  const afkCmd = `${settings.getPrefix(message.guild.id)}afk`.toLowerCase();
  if (self && autoEnabled(message.guild.id) && !(message.content || '').toLowerCase().startsWith(afkCmd)) {
    remove(message.guild.id, message.author.id);
    await message.channel.send({
      ...payload({ body: `<@${message.author.id}> n'est plus AFK.`, color: COLORS.green }),
      allowedMentions: { users: [message.author.id] }
    }).catch(() => {});
  }
  const mentioned = message.mentions?.users;
  if (!mentioned?.size) return;
  for (const user of mentioned.values()) {
    if (user.bot) continue;
    const entry = users(message.guild.id)[user.id];
    if (!entry) continue;
    await message.channel.send({
      ...payload({ body: `<@${user.id}> est AFK : ${entry.reason} (depuis ${fmtDuration(Date.now() - entry.at)})`, color: COLORS.yellow }),
      allowedMentions: { users: [user.id] }
    }).catch(() => {});
  }
}

module.exports = { KEY, users, set, remove, save, autoEnabled, setAuto, onMessage };
