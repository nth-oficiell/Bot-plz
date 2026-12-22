const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

// Prefixes par serveur (commandes .prefix ...) : data/prefixes.json.
// Sans entree pour le serveur, le prefixe du bot (config.js, defaut ".") est utilise.
const FILE = path.join(botconfig.dataDir(), 'prefixes.json');
const MAX_PREFIX = 5;
let cache = null;

function valid(p) {
  return typeof p === 'string' && p.length >= 1 && p.length <= MAX_PREFIX && !/\s/.test(p);
}

function load() {
  if (cache) return cache;
  cache = {};
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [gid, p] of Object.entries(raw)) {
        if (valid(p)) cache[String(gid)] = p;
      }
    }
  } catch {}
  return cache;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(load()));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des préfixes impossible :', e.message);
  }
}

function get(guildId) {
  if (guildId === undefined || guildId === null) return null;
  const p = load()[String(guildId)];
  return valid(p) ? p : null;
}

function current(guildId) {
  return get(guildId) ?? botconfig.get().prefix;
}

function set(guildId, p) {
  if (!valid(p)) return null;
  load()[String(guildId)] = p;
  save();
  return p;
}

function reset(guildId) {
  const db = load();
  const key = String(guildId);
  if (!(key in db)) return false;
  delete db[key];
  save();
  return true;
}

module.exports = { FILE, MAX_PREFIX, get, current, set, reset };
