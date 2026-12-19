const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'owners.json');
let cache = null;

// Owner principal : celui configure par le manager (ownerId dans config.js)
function primary() {
  const id = botconfig.get().ownerId;
  return id ? String(id) : null;
}

function load() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.owners) ? raw.owners : []);
    cache = [...new Set(arr.map(String).filter(Boolean))];
  } catch { cache = []; }
  return cache;
}

function save() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ owners: load() }, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde des owners impossible :', e); }
}

// Owners ajoutes avec +owner add (sans l'owner principal)
function extra() {
  const p = primary();
  return load().filter((id) => id !== p);
}

function list() {
  const p = primary();
  return [...(p ? [p] : []), ...extra()];
}

function isOwner(userId) {
  if (!userId) return false;
  const id = String(userId);
  if (primary() === id) return true;
  return load().includes(id);
}

function isPrimary(userId) {
  const p = primary();
  return !!p && !!userId && String(userId) === p;
}

function add(userId) {
  const id = String(userId || '').trim();
  if (!/^\d{17,20}$/.test(id)) return false;
  if (!isOwner(id)) {
    load().push(id);
    save();
  }
  return true;
}

function remove(userId) {
  const id = String(userId || '').trim();
  const arr = load();
  const idx = arr.indexOf(id);
  if (idx === -1) return false;
  arr.splice(idx, 1);
  save();
  return true;
}

function clear() {
  const arr = load();
  if (!arr.length) return 0;
  const n = arr.length;
  arr.length = 0;
  save();
  return n;
}

module.exports = { primary, list, extra, isOwner, isPrimary, add, remove, clear };
