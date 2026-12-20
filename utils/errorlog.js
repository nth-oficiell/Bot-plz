// Journal des erreurs des bots clients et du manager.
// Conserve les 200 dernieres erreurs dans data/db.json (data.errors) et les envoie
// dans le salon config.channels.errors si ce salon est renseigne.
const config = require('../config');
const { data, save } = require('./db');
const { text, sep, v2 } = require('./ui');

const MAX_ENTRIES = 200;
const THROTTLE_MS = 60 * 1000;

let clientRef = null;
const lastSent = new Map();

function setClient(client) {
  clientRef = client;
}

function add(entry) {
  if (!Array.isArray(data.errors)) data.errors = [];
  data.errors.push(entry);
  if (data.errors.length > MAX_ENTRIES) data.errors.splice(0, data.errors.length - MAX_ENTRIES);
  save();
}

function clean(value, max) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').replace(/`/g, "'").slice(0, max);
}

async function notify(entry) {
  const channelId = config.channels?.errors;
  if (!channelId || !clientRef) return;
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
  const list = (data.errors || []).filter(e => !filter || e.subId === filter);
  return list.slice(-limit).reverse();
}

function clear() {
  data.errors = [];
  save();
}

module.exports = { setClient, record, recent, clear };
