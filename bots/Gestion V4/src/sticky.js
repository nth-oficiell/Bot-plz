const store = require('./store');
const { payload, COLORS } = require('./core');
const { brut } = require('./ui');

const KEY = 'sticky';
const timers = new Map();

function channels(guildId) {
  const raw = store.peek(guildId, KEY);
  return raw?.channels && typeof raw.channels === 'object' ? raw.channels : {};
}

function save(guildId, list) {
  store.set(guildId, KEY, { channels: list });
}

async function deleteMessage(channel, messageId) {
  if (!messageId) return;
  const msg = await channel.messages.fetch(messageId).catch(() => null);
  if (msg) await msg.delete().catch(() => {});
}

async function setSticky(channel, content, by) {
  const guild = channel.guild;
  const list = channels(guild.id);
  const old = list[channel.id];
  if (old?.messageId) await deleteMessage(channel, old.messageId);
  const msg = await brut(() => channel.send(payload({ body: content.slice(0, 2000), color: COLORS.blue, footer: 'Message épinglé automatiquement' })));
  list[channel.id] = { content, messageId: msg.id, updatedAt: Date.now(), by: by || null };
  save(guild.id, list);
  return msg;
}

async function removeSticky(guild, channelId) {
  const list = channels(guild.id);
  const old = list[channelId];
  if (!old) return false;
  const ch = guild.channels.cache.get(channelId);
  if (ch?.isTextBased()) await deleteMessage(ch, old.messageId);
  delete list[channelId];
  save(guild.id, list);
  return true;
}

async function refresh(guild, channelId) {
  const list = channels(guild.id);
  const item = list[channelId];
  if (!item) return;
  const ch = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  if (!ch?.isTextBased()) { delete list[channelId]; save(guild.id, list); return; }
  await deleteMessage(ch, item.messageId);
  const msg = await brut(() => ch.send(payload({ body: item.content.slice(0, 2000), color: COLORS.blue, footer: 'Message épinglé automatiquement' }))).catch(() => null);
  if (!msg) return;
  item.messageId = msg.id;
  item.updatedAt = Date.now();
  save(guild.id, list);
}

function onMessage(message) {
  if (!message.guild || message.author?.bot) return;
  const item = channels(message.guild.id)[message.channelId];
  if (!item) return;
  const key = `${message.guild.id}:${message.channelId}`;
  if (timers.has(key)) clearTimeout(timers.get(key));
  const timer = setTimeout(() => {
    timers.delete(key);
    refresh(message.guild, message.channelId).catch(() => {});
  }, 1500);
  if (typeof timer.unref === 'function') timer.unref();
  timers.set(key, timer);
}

module.exports = { KEY, channels, save, setSticky, removeSticky, onMessage, refresh };
