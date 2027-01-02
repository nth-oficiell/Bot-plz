const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'backups.json');
const botconfig = require('./botconfig');
// Réglables depuis le panel web (config.js).
const maxBackups = () => Number(botconfig.get().backupMax) || 10;
const cooldownMs = () => (Number(botconfig.get().backupCooldown) || 25) * 60 * 1000;
const MAX_NAME = 60;

let cache = null;

// Ancien format (v1) : sauvegardes rangées par serveur. Nouveau format (v2) : rangées par utilisateur,
// pour pouvoir créer une sauvegarde sur un serveur et la restaurer sur un autre.
function migrate(old) {
  const out = { _v: 2 };
  const all = [];
  for (const g of Object.values(old)) {
    if (!g || !Array.isArray(g.backups)) continue;
    for (const b of g.backups) if (b && b.createdBy) all.push(b);
  }
  all.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
  for (const b of all) {
    const u = String(b.createdBy);
    if (!out[u]) out[u] = { nextId: 1, backups: [] };
    out[u].backups.push({ ...b, id: String(out[u].nextId++) });
  }
  return out;
}

function load() {
  if (cache) return cache;
  let d = null;
  try {
    d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    // La prochaine sauvegarde écraserait le fichier : on en garde une copie.
    if (e.code !== 'ENOENT') {
      console.error('[backup] sauvegardes illisibles, copie gardée :', e.message);
      try { fs.renameSync(FILE, `${FILE}.abime-${Date.now()}`); } catch {}
    }
  }
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    cache = { _v: 2 };
  } else if (d._v === 2) {
    cache = d;
  } else {
    try { fs.copyFileSync(FILE, `${FILE}.v1.bak`); } catch {}
    cache = migrate(d);
    try { save(cache); } catch {}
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

function guildEntry(d, ownerId, create = false) {
  const id = String(ownerId);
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
  const conversations = Array.isArray(data.messages) ? data.messages : [];
  const messageCount = conversations.reduce((n, c) => n + (Array.isArray(c?.messages) ? c.messages.length : 0), 0);
  return {
    id: String(rec.id),
    name: rec.name || 'Sauvegarde',
    createdAt: Number(rec.createdAt) || 0,
    createdBy: rec.createdBy || null,
    guildName: rec.guildName || '',
    auto: rec.auto || null,
    roles: Array.isArray(data.roles) ? data.roles.length : 0,
    categories: Array.isArray(data.categories) ? data.categories.length : 0,
    channels: Array.isArray(data.channels) ? data.channels.length : 0,
    members: Array.isArray(data.members) ? data.members.length : 0,
    bans: Array.isArray(data.bans) ? data.bans.length : 0,
    emojis: Array.isArray(data.emojis) ? data.emojis.length : 0,
    stickers: Array.isArray(data.stickers) ? data.stickers.length : 0,
    messages: messageCount,
    posts: conversations.filter(c => c?.kind === 'post').length,
    modules: Array.isArray(data.modules) ? data.modules : ['roles', 'categories', 'channels']
  };
}

function list(ownerId) {
  const g = guildEntry(load(), ownerId);
  if (!g) return [];
  return g.backups.map(summarize).sort((a, b) => (b.createdAt - a.createdAt) || (Number(b.id) - Number(a.id)));
}

function get(ownerId, id) {
  const g = guildEntry(load(), ownerId);
  if (!g) return null;
  return g.backups.find(b => String(b.id) === String(id)) || null;
}

function create(ownerId, { name, createdBy, data, guildName, cooldown = false, auto = null }) {
  const d = load();
  const g = guildEntry(d, ownerId, true);
  if (g.backups.length >= maxBackups()) {
    throw new Error(`Limite de ${maxBackups()} sauvegardes atteinte. Supprime une sauvegarde avant d'en créer une nouvelle.`);
  }
  const rec = {
    id: String(g.nextId++),
    name: cleanName(name),
    createdAt: Date.now(),
    createdBy: createdBy || null,
    guildName: String(guildName || '').slice(0, 100),
    ...(auto ? { auto: String(auto) } : {}),
    data
  };
  g.backups.push(rec);
  if (cooldown) g.lastCreatedAt = rec.createdAt;
  save(d);
  return rec;
}

// Temps restant (ms) avant de pouvoir recréer une sauvegarde depuis le panneau
function cooldownLeft(ownerId) {
  const g = guildEntry(load(), ownerId);
  const last = Number(g?.lastCreatedAt) || 0;
  return Math.max(0, last + cooldownMs() - Date.now());
}

function remove(ownerId, id) {
  const d = load();
  const g = guildEntry(d, ownerId);
  if (!g) return null;
  const idx = g.backups.findIndex(b => String(b.id) === String(id));
  if (idx === -1) return null;
  const [removed] = g.backups.splice(idx, 1);
  save(d);
  return removed;
}

module.exports = { DATA_DIR, FILE, get MAX_BACKUPS() { return maxBackups(); }, get COOLDOWN_MS() { return cooldownMs(); }, cooldownLeft, cleanName, list, get, create, remove, summarize };
