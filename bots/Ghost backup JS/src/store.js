const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'backups.json');
const MAX_BACKUPS = 10;
const MAX_NAME = 60;

let cache = null;

function load() {
  if (cache) return cache;
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = d && typeof d === 'object' && !Array.isArray(d) ? d : {};
  } catch {
    cache = {};
  }
  return cache;
}

function save(d) {
  cache = d;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(d));
  fs.renameSync(tmp, FILE);
}

function cleanName(name, fallback = 'Sauvegarde') {
  const s = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return s || fallback;
}

function guildEntry(d, guildId, create = false) {
  const id = String(guildId);
  if (!d[id] && create) d[id] = { nextId: 1, backups: [] };
  const g = d[id];
  if (!g || typeof g !== 'object') return null;
  if (!Array.isArray(g.backups)) g.backups = [];
  if (!Number.isInteger(g.nextId) || g.nextId < 1) {
    g.nextId = g.backups.reduce((max, b) => Math.max(max, Number(b?.id) || 0), 0) + 1;
  }
  return g;
}

function summarize(rec) {
  const data = rec.data && typeof rec.data === 'object' ? rec.data : {};
  return {
    id: String(rec.id),
    name: rec.name || 'Sauvegarde',
    createdAt: Number(rec.createdAt) || 0,
    createdBy: rec.createdBy || null,
    guildName: rec.guildName || '',
    roles: Array.isArray(data.roles) ? data.roles.length : 0,
    categories: Array.isArray(data.categories) ? data.categories.length : 0,
    channels: Array.isArray(data.channels) ? data.channels.length : 0
  };
}

function list(guildId) {
  const g = guildEntry(load(), guildId);
  if (!g) return [];
  return g.backups.map(summarize).sort((a, b) => (b.createdAt - a.createdAt) || (Number(b.id) - Number(a.id)));
}

function get(guildId, id) {
  const g = guildEntry(load(), guildId);
  if (!g) return null;
  return g.backups.find(b => String(b.id) === String(id)) || null;
}

function create(guildId, { name, createdBy, data, guildName }) {
  const d = load();
  const g = guildEntry(d, guildId, true);
  if (g.backups.length >= MAX_BACKUPS) {
    throw new Error(`Limite de ${MAX_BACKUPS} sauvegardes atteinte. Supprime une sauvegarde avant d'en créer une nouvelle.`);
  }
  const rec = {
    id: String(g.nextId++),
    name: cleanName(name),
    createdAt: Date.now(),
    createdBy: createdBy || null,
    guildName: String(guildName || '').slice(0, 100),
    data
  };
  g.backups.push(rec);
  save(d);
  return rec;
}

function remove(guildId, id) {
  const d = load();
  const g = guildEntry(d, guildId);
  if (!g) return null;
  const idx = g.backups.findIndex(b => String(b.id) === String(id));
  if (idx === -1) return null;
  const [removed] = g.backups.splice(idx, 1);
  save(d);
  return removed;
}

module.exports = { DATA_DIR, FILE, MAX_BACKUPS, cleanName, list, get, create, remove, summarize };
