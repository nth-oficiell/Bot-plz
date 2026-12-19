const { readFileSync, writeFileSync, existsSync, mkdirSync } = require('fs');
const { dirname, join } = require('path');

const botconfig = require('./botconfig');
const DB_PATH = join(__dirname, '..', 'data', 'db.json');

let cache = null;
let dirty = false;
let timer = null;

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
    ranks: {}
  };
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!dirty || !cache) return;
  dirty = false;
  try {
    ensureDir();
    writeFileSync(DB_PATH, JSON.stringify(cache));
  } catch (e) { console.error('[sanction] sauvegarde impossible :', e.message); }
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
  timer = setTimeout(flush, 300);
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
    const db = JSON.parse(readFileSync(DB_PATH, 'utf-8'));
    if (!db.chefGestion) db.chefGestion = [];
    cache = db;
  } catch {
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

function isOwner(member) {
  const cfg = botconfig.get();
  if (cfg.ownerId && member.id === cfg.ownerId) return true;
  if (member.guild && member.guild.ownerId === member.id) return true;
  if (cfg.ownerRoleId && member.roles.cache.has(cfg.ownerRoleId)) return true;
  return false;
}

function getUserPerm(member) {
  const db = load();
  for (let p = 12; p >= 1; p--) {
    const roles = db.perms[p] || [];
    if (roles.some(roleId => member.roles.cache.has(roleId))) {
      return p;
    }
  }
  return 0;
}

function getCommandsForPerm(perm) {
  const commandsByPerm = {
    1: ['absence', 'help', 'helpall', 'invite', 'onepage', 'perm', 'removeabsence', 'rolemembers', 'sanction', 'support', 'user', 'warn'],
    2: ['avert', 'banner'],
    3: ['avertlist', 'mutelist', 'pic', 'tempmute'],
    4: [],
    5: ['absencelist', 'mute'],
    6: ['banlist', 'clear', 'rank'],
    7: ['clearsanction', 'delsanction', 'gestion', 'removeavert'],
    8: ['kick', 'unmute'],
    9: ['unban'],
    10: [],
    11: [],
    12: []
  };
  return commandsByPerm[perm] || [];
}

function getAllCommandsUpToPerm(userPerm) {
  const all = [];
  for (let p = 1; p <= userPerm; p++) {
    const cmds = getCommandsForPerm(p);
    cmds.forEach(c => { if (!all.includes(c)) all.push(c); });
  }
  return all.sort();
}

module.exports = { getDb, saveDb, isOwner, getUserPerm, getCommandsForPerm, getAllCommandsUpToPerm };
