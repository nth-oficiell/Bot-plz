const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'global.json');

const DEFAULTS = {
  prefix: null,
  color: null,
  status: { presence: 'online', type: 'Watching', text: '+help', url: 'https://twitch.tv/discord', custom: false },
  rotation: false,
  helpType: 'menu',
  homePage: true,
  blacklist: {},
  commandTop: {},
};

let db = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { db = {}; }
  db = { ...structuredClone(DEFAULTS), ...db, status: { ...DEFAULTS.status, ...(db.status || {}) } };
  return db;
}

function save() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(load(), null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde de la configuration globale impossible :', e); }
}

const get = () => load();

function set(patch) {
  Object.assign(load(), patch);
  save();
}

module.exports = { get, set, save };
