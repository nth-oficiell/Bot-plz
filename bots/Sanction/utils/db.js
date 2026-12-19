const { readFileSync, writeFileSync, existsSync, mkdirSync } = require('fs');
const { dirname } = require('path');

const botconfig = require('./botconfig');
const DB_PATH = require('path').join(__dirname, '..', 'data', 'db.json');

function ensureDir() {
  const dir = dirname(DB_PATH);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

function load() {
  ensureDir();
  if (!existsSync(DB_PATH)) {
    const defaultDb = {
      perms: {
        1: [], 2: [], 3: [], 4: [], 5: [],
        6: [], 7: [], 8: [], 9: [], 10: [], 11: [], 12: []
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
    save(defaultDb);
    return defaultDb;
  }
  const db = JSON.parse(readFileSync(DB_PATH, 'utf-8'));
  if (!db.chefGestion) db.chefGestion = [];
  return db;
}

function save(data) {
  ensureDir();
  writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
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
