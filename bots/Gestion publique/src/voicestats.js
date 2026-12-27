const store = require('./store');

// Temps passé en vocal, par serveur et par membre (en millisecondes), et temps passé
// en vocal à deux (duos). Le salon AFK ne compte pas.
const KEY = 'voicestats';
const live = new Map();     // `${guildId}:${userId}` -> début de la session en cours
const chMembers = new Map(); // `${guildId}:${channelId}` -> Set(userId) présents
const pairLive = new Map();  // `${guildId}:${a}|${b}` -> début du duo en cours
let saveTimer = null;
const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; store.save(); }, 30000); };

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function add(guildId, userId, ms) {
  if (ms <= 0) return;
  const s = store.get(guildId, KEY, { users: {}, duos: {}, since: Date.now() });
  s.users[userId] = (s.users[userId] || 0) + ms;
  saveSoon();
}
function addDuo(guildId, pk, ms) {
  if (ms <= 0) return;
  const s = store.get(guildId, KEY, { users: {}, duos: {}, since: Date.now() });
  s.duos = s.duos || {};
  s.duos[pk] = (s.duos[pk] || 0) + ms;
  saveSoon();
}

const realChannel = (guild, id) => (id && id !== guild.afkChannelId ? id : null);

function enter(guild, userId, channelId, now) {
  const setKey = `${guild.id}:${channelId}`;
  const set = chMembers.get(setKey) || new Set();
  for (const other of set) if (other !== userId) pairLive.set(`${guild.id}:${pairKey(userId, other)}`, now);
  set.add(userId);
  chMembers.set(setKey, set);
}
function leave(guild, userId, channelId, now) {
  const setKey = `${guild.id}:${channelId}`;
  const set = chMembers.get(setKey);
  if (!set) return;
  set.delete(userId);
  for (const other of set) {
    const lk = `${guild.id}:${pairKey(userId, other)}`;
    const start = pairLive.get(lk);
    if (start != null) { addDuo(guild.id, pairKey(userId, other), now - start); pairLive.delete(lk); }
  }
  if (!set.size) chMembers.delete(setKey);
}

function onVoiceState(oldState, newState) {
  const member = newState.member || oldState.member;
  if (!member || member.user.bot) return;
  const guild = member.guild;
  const now = Date.now();
  const k = `${guild.id}:${member.id}`;
  const from = realChannel(guild, oldState.channelId);
  const to = realChannel(guild, newState.channelId);
  if (from === to) return; // simple mute/deaf, rien à changer

  if (from) { add(guild.id, member.id, now - (live.get(k) || now)); live.delete(k); leave(guild, member.id, from, now); }
  if (to) { live.set(k, now); enter(guild, member.id, to, now); }
}

// Au démarrage : reprendre les membres déjà en vocal.
function resume(client) {
  const now = Date.now();
  live.clear(); chMembers.clear(); pairLive.clear();
  for (const g of client.guilds.cache.values()) {
    for (const vs of g.voiceStates.cache.values()) {
      const ch = realChannel(g, vs.channelId);
      if (!ch || vs.member?.user.bot) continue;
      live.set(`${g.id}:${vs.id}`, now);
      enter(g, vs.id, ch, now);
    }
  }
}

// Range le temps en cours, pour qu'un redémarrage ne fasse pas perdre une longue session.
function flush() {
  const now = Date.now();
  for (const [k, start] of live) { const [g, u] = k.split(':'); add(g, u, now - start); live.set(k, now); }
  for (const [k, start] of pairLive) { const i = k.indexOf(':'); addDuo(k.slice(0, i), k.slice(i + 1), now - start); pairLive.set(k, now); }
}

function totals(guildId) {
  const users = { ...(store.peek(guildId, KEY)?.users || {}) };
  const t = Date.now();
  for (const [k, start] of live) { const [g, u] = k.split(':'); if (g === guildId) users[u] = (users[u] || 0) + (t - start); }
  return users;
}
function duoTotals(guildId) {
  const duos = { ...(store.peek(guildId, KEY)?.duos || {}) };
  const t = Date.now();
  for (const [k, start] of pairLive) {
    const i = k.indexOf(':'); const g = k.slice(0, i), pk = k.slice(i + 1);
    if (g === guildId) duos[pk] = (duos[pk] || 0) + (t - start);
  }
  return duos;
}

function fmt(ms) {
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d) return `${d} j ${h % 24} h`;
  if (h) return `${h} h ${m % 60} min`;
  return `${m} min`;
}

module.exports = { onVoiceState, resume, flush, totals, duoTotals, fmt, live };
