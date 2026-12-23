// Rappels (+remind) enregistrés sur disque : ils survivent à un redémarrage du bot.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'reminders.json');
const MAX_PER_USER = 25;
const reminderPayload = (r, inChannel) => require('./core').payload({
  title: 'Rappel',
  body: `${inChannel ? `<@${r.userId}> ` : ''}${r.text.slice(0, 500)}\n-# Programmé <t:${Math.floor(r.created / 1000)}:R>`,
  footer: 'Rappel programmé',
});
const MAX_MS = 30 * 24 * 60 * 60 * 1000;
const TICK_MS = 15000;

let list = null;
let timer = null;

function load() {
  if (list) return list;
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    list = Array.isArray(parsed) ? parsed.filter(r => r && r.id && r.userId && r.at) : [];
  } catch { list = []; }
  return list;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(load()));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('[rappels] sauvegarde impossible :', e.message); }
}

const ofUser = userId => load().filter(r => r.userId === userId).sort((a, b) => a.at - b.at);

function add({ userId, guildId, channelId, text, ms }) {
  if (ofUser(userId).length >= MAX_PER_USER) return { error: `Tu as déjà ${MAX_PER_USER} rappels en attente.` };
  const r = { id: Math.random().toString(36).slice(2, 8).toUpperCase(), userId, guildId, channelId, text: String(text).slice(0, 500), at: Date.now() + ms, created: Date.now() };
  load().push(r);
  save();
  return { reminder: r };
}

function remove(userId, n) {
  const mine = ofUser(userId);
  const r = mine[n - 1];
  if (!r) return null;
  list = load().filter(x => x !== r);
  save();
  return r;
}

async function deliver(client, r, payload) {
  const body = payload(r);
  try {
    const user = await client.users.fetch(r.userId);
    await user.send(body);
    return;
  } catch {}
  const ch = client.channels?.cache?.get(r.channelId) || await client.channels?.fetch?.(r.channelId).catch(() => null);
  if (ch && typeof ch.send === 'function') {
    await ch.send({ ...payload(r, true), allowedMentions: { users: [r.userId] } }).catch(() => {});
  }
}

// payload(reminder, inChannel) construit le message du rappel.
// Appelé au démarrage et par +remind : un seul minuteur, qui suit toujours le client actuel
// (le manager peut redémarrer le bot dans le même processus).
let current = null;
function start(client, payload = reminderPayload) {
  current = { client, payload };
  if (timer) return;
  const tick = async () => {
    if (!current?.client?.isReady?.() && current?.client?.isReady) return;
    const now = Date.now();
    const due = load().filter(r => r.at <= now);
    if (!due.length) return;
    list = load().filter(r => r.at > now);
    save();
    for (const r of due) await deliver(current.client, r, current.payload).catch(() => {});
  };
  timer = setInterval(() => tick().catch(e => console.error('[rappels]', e)), TICK_MS);
  if (typeof timer.unref === 'function') timer.unref();
  tick().catch(() => {});
}

module.exports = { MAX_PER_USER, MAX_MS, add, remove, ofUser, start };
