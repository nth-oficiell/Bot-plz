const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

// Statistiques cumulees et derniers envois par membre.
const FILE = path.join(botconfig.dataDir(), 'stats.json');
const HISTORY_KEEP = 10;
const HISTORY_SHOW = 3;
let cache = null;

function load() {
  if (cache) return cache;
  const db = { users: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw && raw.users && typeof raw.users === 'object') db.users = raw.users;
  } catch {}
  cache = db;
  return cache;
}

function save() {
  try {
    const db = load();
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[dmall] sauvegarde des statistiques impossible :', e.message);
  }
}

function count(v) {
  return Math.max(0, Math.floor(Number(v) || 0));
}

function cleanHistory(list) {
  return (Array.isArray(list) ? list : [])
    .filter(h => h && typeof h === 'object')
    .slice(0, HISTORY_KEEP)
    .map(h => ({
      at: Math.round(Number(h.at) || 0),
      server: String(h.server || 'Serveur').slice(0, 80),
      sent: count(h.sent),
      failed: count(h.failed),
      stopped: !!h.stopped,
    }));
}

function get(userId) {
  const u = load().users[String(userId)] || {};
  return {
    runs: count(u.runs),
    sent: count(u.sent),
    failed: count(u.failed),
    stopped: count(u.stopped),
    history: cleanHistory(u.history),
  };
}

function record(userId, run) {
  const id = String(userId);
  const db = load();
  const u = db.users[id] || (db.users[id] = { runs: 0, sent: 0, failed: 0, stopped: 0, history: [] });
  const sent = count(run?.sent);
  const failed = count(run?.failed);
  const stopped = !!run?.stopped;
  u.runs = count(u.runs) + 1;
  u.sent = count(u.sent) + sent;
  u.failed = count(u.failed) + failed;
  u.stopped = count(u.stopped) + (stopped ? 1 : 0);
  const history = cleanHistory(u.history);
  history.unshift({
    at: Math.round(Number(run?.at) || Date.now()),
    server: String(run?.server || 'Serveur').slice(0, 80),
    sent,
    failed,
    stopped,
  });
  u.history = history.slice(0, HISTORY_KEEP);
  save();
  return get(id);
}

module.exports = { FILE, HISTORY_KEEP, HISTORY_SHOW, get, record };
