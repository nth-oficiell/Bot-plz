const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const botconfig = require('./botconfig');

const file = () => path.join(botconfig.dataDir(), 'db.json');

let cache = null;

function defaults() {
  return { counter: 1, subs: [] };
}

function load() {
  if (cache) return cache;
  cache = defaults();
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (raw && typeof raw === 'object') {
      cache = { ...cache, ...raw, subs: Array.isArray(raw.subs) ? raw.subs : [] };
    }
  } catch {}
  if (!Number.isFinite(cache.counter) || cache.counter < 1) {
    cache.counter = cache.subs.reduce((max, s) => Math.max(max, Number(s.id) || 0), 0) + 1;
  }
  return cache;
}

function save() {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(load(), null, 2));
  fs.renameSync(tmp, f);
}

function list() {
  return load().subs;
}

function find(id) {
  return load().subs.find(s => s.id === Number(id)) || null;
}

function add(fields) {
  const d = load();
  const sub = { id: d.counter++, ...fields, createdAt: Date.now() };
  d.subs.push(sub);
  save();
  return sub;
}

function remove(id) {
  const d = load();
  const idx = d.subs.findIndex(s => s.id === Number(id));
  if (idx === -1) return null;
  const [sub] = d.subs.splice(idx, 1);
  save();
  return sub;
}

function genCode() {
  return crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g).join('-');
}

function reset() {
  cache = null;
}

module.exports = { load, save, list, find, add, remove, genCode, reset };
