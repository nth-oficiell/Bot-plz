const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'guilds.json');
let db = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  return db;
}

function save() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(load(), null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde impossible :', e); }
}

const peek = (guildId, key) => load()[guildId]?.[key];

function get(guildId, key, defaults) {
  const d = load();
  const g = (d[guildId] ??= {});
  g[key] = { ...structuredClone(defaults), ...(g[key] || {}) };
  return g[key];
}

function set(guildId, key, value) {
  const d = load();
  (d[guildId] ??= {})[key] = value;
  save();
}

const guildsWith = (key) => Object.entries(load()).filter(([, v]) => v?.[key]).map(([id]) => id);

module.exports = { peek, get, set, save, guildsWith };
