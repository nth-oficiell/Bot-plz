const { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } = require('fs');
const { dirname, join } = require('path');

const botconfig = require('./botconfig');
const DB_PATH = join(__dirname, '..', 'data', 'db.json');

let cache = null;
let dirty = false;
let timer = null;
let cost = 0; // durée de la dernière écriture, en ms

function ensureDir() {
  const dir = dirname(DB_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function defaultDb() {
  return {
    perms: {
      1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 10: [], 11: [], 12: []
    },
    gestions: {
      staff: [],
      abus: [],
      animateur: []
    },
    chefGestion: [],
    muteRole: null,
    sanctions: {},
    avertissements: {},
    mutes: {},
    bans: {},
    ranks: {},
    absences: {},
    invites: {},
    inviteMembers: {}
  };
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!dirty || !cache) return;
  dirty = false;
  const t0 = performance.now();
  try {
    ensureDir();
    const tmp = `${DB_PATH}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(cache));
    renameSync(tmp, DB_PATH);
  } catch (e) { console.error('[sanction] sauvegarde impossible :', e.message); }
  cost = performance.now() - t0;
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

function markDirty() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(flush, Math.min(5000, Math.max(300, cost * 20))); // un gros fichier est écrit moins souvent
}

// Base gardee en memoire : plus de lecture/ecriture complete du fichier a chaque commande.
function load() {
  if (cache) return cache;
  if (!existsSync(DB_PATH)) {
    cache = defaultDb();
    markDirty();
    return cache;
  }
  try {
    const raw = JSON.parse(readFileSync(DB_PATH, 'utf-8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('db invalide');
    const base = defaultDb();
    cache = { ...base, ...raw };
    const perms = { ...base.perms, ...(raw.perms && typeof raw.perms === 'object' ? raw.perms : {}) };
    for (let p = 1; p <= 12; p++) perms[p] = Array.isArray(perms[p]) ? perms[p] : [];
    cache.perms = perms;
    const gestions = { ...base.gestions, ...(raw.gestions && typeof raw.gestions === 'object' ? raw.gestions : {}) };
    for (const key of ['staff', 'abus', 'animateur']) gestions[key] = Array.isArray(gestions[key]) ? gestions[key] : [];
    cache.gestions = gestions;
    if (!Array.isArray(cache.chefGestion)) cache.chefGestion = [];
    for (const key of ['sanctions', 'avertissements', 'mutes', 'bans', 'ranks', 'absences', 'invites', 'inviteMembers']) {
      if (!cache[key] || typeof cache[key] !== 'object' || Array.isArray(cache[key])) cache[key] = {};
    }
  } catch (e) {
    // La prochaine sauvegarde écraserait le fichier : on en garde une copie.
    console.error('[sanction] base illisible, copie gardée :', e.message);
    try { renameSync(DB_PATH, `${DB_PATH}.abime-${Date.now()}`); } catch {}
    cache = defaultDb();
  }
  return cache;
}

function save(data) {
  if (data) cache = data;
  markDirty();
}

function getDb() {
  return load();
}

function saveDb(data) {
  save(data);
}

function hasAnyRole(member, roleIds) {
  if (!roleIds?.length || !member) return false;
  const roles = member.roles?.cache ?? member.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roleIds.some(id => roles.includes(id));
  if (typeof roles.has === 'function') return roleIds.some(id => roles.has(id));
  return false;
}

function isOwner(member) {
  if (!member) return false;
  const cfg = botconfig.get();
  if (cfg.ownerId && member.id === cfg.ownerId) return true;
  if (member.guild && member.guild.ownerId === member.id) return true;
  return hasAnyRole(member, cfg.ownerRoleId ? [cfg.ownerRoleId] : []);
}

function getUserPerm(member) {
  if (!member) return 0;
  // Le proprietaire du bot, le proprietaire du serveur et le role owner ont tous les droits.
  if (isOwner(member)) return 12;
  return Math.max(rolePerm(member), grantedPerm());
}

// Commande donnée depuis le bot Gestion : elle s'ouvre avec le niveau qu'elle demande, sans donner les autres droits.
function levelOf(name) {
  for (let p = 1; p <= 12; p++) if (getCommandsForPerm(p).includes(name)) return p;
  return 0;
}
const grantedPerm = () => levelOf(globalThis.__glowGranted?.());

function rolePerm(member) {
  const db = load();
  for (let p = 12; p >= 1; p--) {
    // Les roles Chef gestion donnent la Perm 7 (voir /perm).
    const roles = p === 7 ? [...(db.perms[p] || []), ...(db.chefGestion || [])] : (db.perms[p] || []);
    if (hasAnyRole(member, roles)) {
      return p;
    }
  }
  return 0;
}

function getCommandsForPerm(perm) {
  const commandsByPerm = {
    1: ['absence', 'help', 'helpall', 'invite', 'onepage', 'perm', 'raison', 'removeabsence', 'rolemembers', 'sanction', 'user', 'warn'],
    2: ['avert', 'banner'],
    3: ['avertlist', 'mutelist', 'pic', 'tempmute'],
    4: [],
    5: ['absencelist', 'mute'],
    6: ['banlist', 'clear', 'rank', 'staffstats'],
    7: ['clearsanction', 'delsanction', 'gestion', 'removeavert'],
    8: ['kick', 'unmute'],
    9: ['unban'],
    10: [],
    11: [],
    12: ['setchefgestion', 'setgest', 'setmute', 'setperm']
  };
  return commandsByPerm[perm] || [];
}

function getAllCommandsUpToPerm(userPerm, ctx = null) {
  const all = [];
  for (let p = 1; p <= userPerm; p++) {
    const cmds = getCommandsForPerm(p);
    cmds.forEach(c => { if (!all.includes(c)) all.push(c); });
  }
  // Et celles données depuis Gestion à cette personne.
  if (ctx?.client?.commandGranted) for (let p = userPerm + 1; p <= 11; p++) all.push(...getCommandsForPerm(p).filter(c => ctx.client.commandGranted(ctx, c)));
  return all.sort();
}

module.exports = { getDb, saveDb, isOwner, getUserPerm, getCommandsForPerm, getAllCommandsUpToPerm };
