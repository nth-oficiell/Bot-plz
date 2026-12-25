const store = require('./store');

// Temps passé en vocal, par serveur et par membre (en millisecondes).
const KEY = 'voicestats';
const live = new Map(); // `${guildId}:${userId}` -> début de la session en cours
let saveTimer = null;
const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; store.save(); }, 30000); };

function add(guildId, userId, ms) {
  if (ms <= 0) return;
  const s = store.get(guildId, KEY, { users: {}, since: Date.now() });
  s.users[userId] = (s.users[userId] || 0) + ms;
  saveSoon();
}

function onVoiceState(oldState, newState) {
  const member = newState.member || oldState.member;
  if (!member || member.user.bot) return;
  const k = `${member.guild.id}:${member.id}`;
  const was = !!oldState.channelId && oldState.channelId !== member.guild.afkChannelId;
  const now = !!newState.channelId && newState.channelId !== member.guild.afkChannelId;
  if (was && !now) { add(member.guild.id, member.id, Date.now() - (live.get(k) || Date.now())); live.delete(k); }
  if (now && !live.has(k)) live.set(k, Date.now());
}

// Au démarrage : reprendre les membres déjà en vocal.
function resume(client) {
  for (const g of client.guilds.cache.values()) {
    for (const vs of g.voiceStates.cache.values()) {
      if (vs.channelId && vs.channelId !== g.afkChannelId && !vs.member?.user.bot) live.set(`${g.id}:${vs.id}`, Date.now());
    }
  }
}

function totals(guildId) {
  const users = { ...(store.peek(guildId, KEY)?.users || {}) };
  const t = Date.now();
  for (const [k, start] of live) {
    const [g, u] = k.split(':');
    if (g === guildId) users[u] = (users[u] || 0) + (t - start);
  }
  return users;
}

function fmt(ms) {
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d) return `${d} j ${h % 24} h`;
  if (h) return `${h} h ${m % 60} min`;
  return `${m} min`;
}

module.exports = { onVoiceState, resume, totals, fmt, live };
