const store = require('./store');

const KEY = 'tempmutes';
const timers = new Map();

function items(guildId) {
  const raw = store.peek(guildId, KEY);
  return raw && typeof raw.items === 'object' && raw.items ? raw.items : {};
}

function save(guildId, list) {
  store.set(guildId, KEY, { items: list });
}

function findMuteRole(guild, roleId) {
  const state = store.get(guild.id, 'moderation', { muteRoleId: null }) || {};
  const names = ['muet', 'muted', 'mute'];
  return (roleId && guild.roles.cache.get(roleId))
    || (state.muteRoleId && guild.roles.cache.get(state.muteRoleId))
    || guild.roles.cache.find(r => names.includes(r.name.toLowerCase())) || null;
}

async function unmute(client, guildId, userId, roleId, reason) {
  if (!client.token) return; // bot arrêté : ce sera fait au prochain démarrage
  const guild = client.guilds.cache.get(guildId);
  if (guild) {
    const member = await guild.members.fetch(userId).catch(() => null);
    const role = findMuteRole(guild, roleId);
    if (member && role) await member.roles.remove(role, reason || 'Fin du mute temporaire').catch(() => {});
  }
  const list = items(guildId);
  if (list[userId]) {
    delete list[userId];
    save(guildId, list);
  }
}

function arm(client, guildId, userId, until, roleId, reason) {
  const key = `${guildId}:${userId}`;
  if (timers.has(key)) clearTimeout(timers.get(key));
  const ms = until - Date.now();
  if (ms > 0) {
    const t = setTimeout(() => {
      if (until - Date.now() > 0) arm(client, guildId, userId, until, roleId, reason);
      else { timers.delete(key); unmute(client, guildId, userId, roleId, reason).catch(() => {}); }
    }, Math.min(ms, 2147483647));
    if (typeof t.unref === 'function') t.unref();
    timers.set(key, t);
  } else {
    timers.delete(key);
    unmute(client, guildId, userId, roleId, reason).catch(() => {});
  }
}

function schedule(client, guildId, userId, until, roleId, reason) {
  const list = items(guildId);
  list[userId] = { userId, until, roleId: roleId || null, reason: reason || '' };
  save(guildId, list);
  arm(client, guildId, userId, until, roleId, reason);
}

function cancel(guildId, userId) {
  const key = `${guildId}:${userId}`;
  if (timers.has(key)) { clearTimeout(timers.get(key)); timers.delete(key); }
  const list = items(guildId);
  if (list[userId]) { delete list[userId]; save(guildId, list); }
}

// Au démarrage : relance les unmutes des mutes temporaires en cours.
function restore(client) {
  for (const guild of client.guilds.cache.values()) {
    const list = items(guild.id);
    for (const [userId, item] of Object.entries(list)) arm(client, guild.id, userId, item.until, item.roleId, item.reason);
  }
}

module.exports = { KEY, items, save, schedule, cancel, restore, findMuteRole };
