const store = require('./store');

const KEY = 'tempbans';
const timers = new Map();

function items(guildId) {
  const raw = store.peek(guildId, KEY);
  return raw && typeof raw.items === 'object' && raw.items ? raw.items : {};
}

function save(guildId, list) {
  store.set(guildId, KEY, { items: list });
}

async function unban(client, guildId, userId, reason) {
  if (!client.token) return; // bot arrêté : ce sera fait au prochain démarrage
  const guild = client.guilds.cache.get(guildId);
  if (guild) await guild.members.unban(userId, reason || 'Fin du bannissement temporaire').catch(() => {});
  const list = items(guildId);
  if (list[userId]) {
    delete list[userId];
    save(guildId, list);
  }
}

function arm(client, guildId, userId, until, reason) {
  const key = `${guildId}:${userId}`;
  if (timers.has(key)) clearTimeout(timers.get(key));
  const ms = until - Date.now();
  if (ms > 0) {
    const t = setTimeout(() => {
      if (until - Date.now() > 0) arm(client, guildId, userId, until, reason);
      else { timers.delete(key); unban(client, guildId, userId, reason).catch(() => {}); }
    }, Math.min(ms, 2147483647));
    if (typeof t.unref === 'function') t.unref();
    timers.set(key, t);
  } else {
    timers.delete(key);
    unban(client, guildId, userId, reason).catch(() => {});
  }
}

function schedule(client, guildId, userId, until, reason) {
  const list = items(guildId);
  list[userId] = { userId, until, reason: reason || '' };
  save(guildId, list);
  arm(client, guildId, userId, until, reason);
}

function cancel(guildId, userId) {
  const key = `${guildId}:${userId}`;
  if (timers.has(key)) { clearTimeout(timers.get(key)); timers.delete(key); }
  const list = items(guildId);
  if (list[userId]) { delete list[userId]; save(guildId, list); }
}

// Au demarrage : relance les debanissements des bannissements temporaires en cours.
function restore(client) {
  for (const guild of client.guilds.cache.values()) {
    const list = items(guild.id);
    for (const [userId, item] of Object.entries(list)) schedule(client, guild.id, userId, item.until, item.reason);
  }
}

module.exports = { KEY, items, save, schedule, cancel, restore };
