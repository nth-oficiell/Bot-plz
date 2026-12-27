const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'buyers.json');
const ID = /^\d{17,20}$/;
let cache = null;

function load() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.users) ? raw.users : []);
    cache = arr.filter((b) => b && ID.test(String(b.id))).map((b) => ({
      id: String(b.id),
      tag: String(b.tag || ''),
      note: String(b.note || ''),
      at: Number(b.at) || 0,
      by: b.by ? String(b.by) : null
    }));
  } catch { cache = []; }
  return cache;
}

function save() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ users: load() }, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('Sauvegarde des buyers impossible :', e); }
}

function list() {
  return load().slice();
}

function get(userId) {
  if (!userId) return null;
  return load().find((b) => b.id === String(userId)) || null;
}

function isBuyer(userId) {
  return !!userId && load().some((b) => b.id === String(userId));
}

function upsert({ id, tag, note, by }) {
  if (!ID.test(String(id || ''))) return { added: false, entry: null };
  const existing = get(id);
  if (existing) {
    if (note) existing.note = String(note).slice(0, 200);
    if (tag) existing.tag = String(tag);
    save();
    return { added: false, entry: existing };
  }
  const entry = {
    id: String(id),
    tag: String(tag || ''),
    note: String(note || '').slice(0, 200),
    at: Date.now(),
    by: by ? String(by) : null
  };
  load().push(entry);
  save();
  return { added: true, entry };
}

function remove(userId) {
  const arr = load();
  const idx = arr.findIndex((b) => b.id === String(userId));
  if (idx === -1) return false;
  arr.splice(idx, 1);
  save();
  return true;
}

function clear() {
  const arr = load();
  const n = arr.length;
  if (!n) return 0;
  arr.length = 0;
  save();
  return n;
}

module.exports = { list, get, isBuyer, upsert, remove, clear };
