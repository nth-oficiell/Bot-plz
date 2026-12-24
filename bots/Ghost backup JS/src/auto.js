// Sauvegardes automatiques, réglées serveur par serveur depuis le site.
// Elles vont dans les sauvegardes du propriétaire du bot (visibles avec /backup).
const backupLib = require('./backup');
const store = require('./store');

const DEFAULTS = { on: false, hours: 24, keep: 3, modules: ['channels', 'settings', 'categories', 'roles'] };
const conf = (client, gid) => ({ ...DEFAULTS, ...(client.panelConf?.(gid)?.gb || {}) });
const mine = (ownerId, gid) => store.list(ownerId).filter(b => b.auto === gid);
const busy = new Set();

async function backupNow(client, sub, guild) {
  if (busy.has(guild.id)) throw new Error('une sauvegarde est déjà en cours');
  busy.add(guild.id);
  try {
    const c = conf(client, guild.id);
    const res = await backupLib.captureGuild(guild, c.modules);
    if (!res.data.modules.length) throw new Error(Object.values(res.errors)[0] || 'aucun module sauvegardé');
    // Les plus anciennes automatiques laissent leur place, jamais celles faites à la main.
    const old = mine(sub.ownerId, guild.id);
    const others = store.list(sub.ownerId).length - old.length;
    const room = Math.max(0, Math.min(c.keep, store.MAX_BACKUPS - others) - 1);
    if (others >= store.MAX_BACKUPS) throw new Error(`limite de ${store.MAX_BACKUPS} sauvegardes atteinte, supprimes-en une avec /backup`);
    for (const b of old.slice(room)) store.remove(sub.ownerId, b.id);
    const day = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
    return store.create(sub.ownerId, { name: `Auto ${guild.name.slice(0, 35)} ${day}`, createdBy: sub.ownerId, data: res.data, guildName: guild.name, auto: guild.id });
  } finally { busy.delete(guild.id); }
}

const failed = new Map(); // serveur -> dernier échec, pour réessayer une heure après
async function tick(client, sub) {
  for (const guild of client.guilds.cache.values()) {
    const c = conf(client, guild.id);
    if (!c.on || Date.now() - (failed.get(guild.id) || 0) < 3600000) continue;
    const last = mine(sub.ownerId, guild.id)[0]?.createdAt || 0;
    if (Date.now() - last < c.hours * 3600000) continue;
    try { await backupNow(client, sub, guild); failed.delete(guild.id); } catch (e) {
      failed.set(guild.id, Date.now());
      console.error(`[backup] automatique impossible sur ${guild.name} :`, e.message);
    }
  }
}

module.exports = { DEFAULTS, conf, mine, backupNow, tick };
