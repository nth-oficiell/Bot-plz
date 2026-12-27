// Journal des erreurs des bots clients et du manager.
// Conserve les 200 dernieres erreurs dans data/errors.json (separe de data/db.json) et les envoie
// dans le salon config.channels.errors si ce salon est renseigne.
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { data, save } = require('./db');
const { text, sep, v2 } = require('./ui');

const MAX_ENTRIES = 200;
const THROTTLE_MS = 60 * 1000;
const FILE = path.join(__dirname, '..', 'data', 'errors.json');

let clientRef = null;
const lastSent = new Map();
let list = null;
let dirty = false;
let timer = null;

// Les bots démarrent avant que le manager soit connecté : leurs erreurs attendent qu'il puisse les envoyer.
let waiting = [];
function setClient(client) {
  clientRef = client;
  const late = waiting;
  waiting = [];
  for (const entry of late) notify(entry).catch(() => {});
}

function writeNow() {
  if (!dirty) return;
  dirty = false;
  if (timer) { clearTimeout(timer); timer = null; }
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ errors: list || [] }));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    dirty = true;
    console.error('[errorlog] sauvegarde impossible :', e.message);
  }
}

function saveLog() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(writeNow, 300);
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  writeNow();
}

process.on('exit', flush);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { flush(); process.exit(0); });
}

function load() {
  if (list) return list;
  list = [];
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const arr = Array.isArray(raw) ? raw : raw?.errors;
    if (Array.isArray(arr)) list = arr.slice(-MAX_ENTRIES);
  } catch {}
  // Reprend les erreurs de l'ancienne base db.json (data.errors) puis les retire de db.json.
  if (Array.isArray(data.errors)) {
    if (data.errors.length) {
      list = [...data.errors, ...list].slice(-MAX_ENTRIES);
      dirty = true;
      writeNow();
    }
    delete data.errors;
    save();
  }
  return list;
}

function add(entry) {
  const items = load();
  items.push(entry);
  if (items.length > MAX_ENTRIES) items.splice(0, items.length - MAX_ENTRIES);
  saveLog();
}

function clean(value, max) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/`/g, "'").slice(0, max);
}

async function notify(entry) {
  const channelId = config.channels?.errors;
  if (!channelId) return;
  if (!clientRef) { if (waiting.length < 30) waiting.push(entry); return; }
  const key = `${entry.subId}:${entry.source}:${entry.message}`;
  const now = Date.now();
  if (now - (lastSent.get(key) || 0) < THROTTLE_MS) return;
  lastSent.set(key, now);
  if (lastSent.size > 300) {
    for (const [k, t] of lastSent) if (now - t > THROTTLE_MS) lastSent.delete(k);
  }
  const channel = clientRef.channels.cache.get(channelId) || await clientRef.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased?.()) return;
  const who = entry.subId
    ? `Bot n°${entry.subId} (${entry.product})${entry.name ? ` · ${entry.name}` : ''}`
    : 'Manager';
  await channel.send({
    ...v2([
      text('## Erreur'),
      sep(),
      text(`**Source :** ${who}${entry.source ? ` · ${entry.source}` : ''}\n**Message :** ${entry.message}\n<t:${Math.floor(entry.at / 1000)}:f>`)
    ]),
    allowedMentions: { parse: [] }
  }).catch(() => {});
}

function record(sub, err, source = '') {
  try {
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : String(err));
    const entry = {
      at: Date.now(),
      subId: sub?.id ?? null,
      product: sub?.product ?? 'Manager',
      name: sub?.name ?? null,
      source: String(source || '').slice(0, 80),
      message: clean(e.message || e, 400),
      stack: String(e.stack || '').split('\n').slice(0, 4).join('\n').slice(0, 800)
    };
    add(entry);
    notify(entry).catch(() => {});
  } catch (e) {
    console.error('[errorlog]', e.message);
  }
}

function recent(limit = 10, filter = null) {
  const items = load();
  const out = [];
  for (let i = items.length - 1; i >= 0 && out.length < limit; i--) {
    const e = items[i];
    if (!filter || e.subId === filter) out.push(e);
  }
  return out;
}

function clear() {
  list = [];
  saveLog();
}

module.exports = { FILE, MAX_ENTRIES, setClient, record, recent, clear, flush };
