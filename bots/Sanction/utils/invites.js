const { getDb, saveDb } = require('./db');

// Cache des utilisations d'invitations par serveur : guildId -> Map(code -> uses).
const cache = new Map();

async function cacheGuild(guild) {
  if (!guild) return null;
  let col;
  try {
    col = await guild.invites.fetch();
  } catch {
    // Permission "Gerer le serveur" manquante : on garde l'ancien cache s'il existe.
    return cache.get(guild.id) || null;
  }
  const map = new Map();
  for (const inv of col.values()) map.set(inv.code, inv.uses || 0);
  cache.set(guild.id, map);
  return map;
}

function start(client) {
  for (const guild of client.guilds.cache.values()) cacheGuild(guild).catch(() => {});
}

function inviteEntry(db, userId) {
  if (!db.invites) db.invites = {};
  if (!db.invites[userId] || typeof db.invites[userId] !== 'object') {
    db.invites[userId] = { joins: 0, leaves: 0, created: 0 };
  }
  return db.invites[userId];
}

function onInviteCreate(invite) {
  if (!invite?.guild) return;
  // Ne met a jour le cache que s'il existe deja (sinon le cache serait incomplet).
  cache.get(invite.guild.id)?.set(invite.code, invite.uses || 0);
  const inviterId = invite.inviter?.id || invite.inviterId;
  if (!inviterId) return;
  const db = getDb();
  const entry = inviteEntry(db, inviterId);
  entry.created = (entry.created || 0) + 1;
  saveDb(db);
}

function onInviteDelete(invite) {
  if (!invite?.guild) return;
  cache.get(invite.guild.id)?.delete(invite.code);
}

async function onMemberAdd(member) {
  const guild = member?.guild;
  if (!guild) return;
  // Sans cache initial (permission manquante), impossible de savoir quelle invitation a servi.
  const before = cache.get(guild.id);
  if (!before) {
    await cacheGuild(guild);
    return;
  }
  let current;
  try {
    current = await guild.invites.fetch();
  } catch {
    return;
  }
  let used = null;
  for (const inv of current.values()) {
    const prev = before.get(inv.code) ?? 0;
    if ((inv.uses || 0) > prev) { used = inv; break; }
  }
  const next = new Map();
  for (const inv of current.values()) next.set(inv.code, inv.uses || 0);
  cache.set(guild.id, next);
  if (!used) return;
  const inviterId = used.inviter?.id || used.inviterId;
  if (!inviterId) return;
  const db = getDb();
  const entry = inviteEntry(db, inviterId);
  entry.joins = (entry.joins || 0) + 1;
  if (!db.inviteMembers || typeof db.inviteMembers !== 'object') db.inviteMembers = {};
  db.inviteMembers[String(member.id)] = inviterId;
  saveDb(db);
}

function onMemberRemove(member) {
  if (!member?.id) return;
  const db = getDb();
  const inviterId = db.inviteMembers?.[String(member.id)];
  if (!inviterId) return;
  const entry = db.invites?.[inviterId];
  if (entry) entry.leaves = (entry.leaves || 0) + 1;
  delete db.inviteMembers[String(member.id)];
  saveDb(db);
}

async function stats(guild, userId) {
  const db = getDb();
  const entry = db.invites?.[String(userId)] || { joins: 0, leaves: 0, created: 0 };
  let active = null;
  if (guild) {
    try {
      const col = await guild.invites.fetch();
      active = 0;
      for (const inv of col.values()) {
        if ((inv.inviter?.id || inv.inviterId) === String(userId)) active += 1;
      }
    } catch {}
  }
  return {
    joins: entry.joins || 0,
    leaves: entry.leaves || 0,
    invites: active !== null ? active : (entry.created || 0),
  };
}

module.exports = { cacheGuild, start, onInviteCreate, onInviteDelete, onMemberAdd, onMemberRemove, stats };
