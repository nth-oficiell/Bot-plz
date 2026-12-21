const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

// Reglages memorises par membre : dernier texte, dernier serveur et derniere vitesse.
const FILE = path.join(botconfig.dataDir(), 'prefs.json');
let cache = null;

function load() {
  if (cache) return cache;
  const db = { users: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw && raw.users && typeof raw.users === 'object') db.users = raw.users;
  } catch {}
  cache = db;
  return cache;
}

function save() {
  try {
    const db = load();
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des reglages impossible :', e.message);
  }
}

function get(userId) {
  const u = load().users[String(userId)] || {};
  return {
    text: typeof u.text === 'string' ? u.text.slice(0, 2000) : '',
    serverId: typeof u.serverId === 'string' ? u.serverId : '',
    delayMs: Math.max(0, Math.round(Number(u.delayMs) || 0)),
  };
}

function update(userId, patch) {
  const id = String(userId);
  const db = load();
  const u = db.users[id] || (db.users[id] = {});
  if (patch && typeof patch === 'object') {
    if ('text' in patch) u.text = String(patch.text || '').slice(0, 2000);
    if ('serverId' in patch) u.serverId = String(patch.serverId || '');
    if ('delayMs' in patch) u.delayMs = Math.max(0, Math.round(Number(patch.delayMs) || 0));
  }
  save();
  return get(id);
}

module.exports = { FILE, get, update };
