// Statistiques par serveur des bots clients : arrivees, departs, messages et sanctions par jour.
// Compte seulement des nombres (aucun contenu de message, aucun pseudo).
// Fichier : data/guildstats.json  { "<subId>": { "<guildId>": { "<AAAA-MM-JJ>": [arrivees, departs, messages, bans, kicks, timeouts] } } }
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'guildstats.json');
const KEEP_DAYS = 30;
const FIELDS = ['joins', 'leaves', 'messages', 'bans', 'kicks', 'timeouts'];
const KICK = 20; // AuditLogEvent.MemberKick

let db = null;
let timer = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch { db = {}; }
  if (typeof db !== 'object' || Array.isArray(db)) db = {};
  return db;
}

function writeNow() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!db) return;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[guildstats] sauvegarde impossible :', e.message);
  }
}

function saveSoon() {
  if (timer) return;
  timer = setTimeout(writeNow, 30000);
  if (timer.unref) timer.unref();
}
process.on('exit', writeNow);

// Jour au fuseau de Paris (AAAA-MM-JJ).
const paris = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
let last = { minute: -1, key: '' };
function dayKey(t) {
  if (t !== undefined) return paris.format(new Date(t));
  const minute = Math.floor(Date.now() / 60000); // appelé à chaque message : le résultat sert une minute
  if (minute !== last.minute) last = { minute, key: paris.format(new Date()) };
  return last.key;
}

function prune(guilds) {
  const oldest = dayKey(Date.now() - KEEP_DAYS * 86400000);
  for (const g of Object.values(guilds)) for (const d of Object.keys(g)) if (d < oldest) delete g[d];
}

function bump(subId, guildId, field, n = 1) {
  if (!guildId) return;
  const d = load();
  const s = (d[subId] ??= {});
  const g = (s[guildId] ??= {});
  const k = dayKey();
  if (!g[k]) { g[k] = [0, 0, 0, 0, 0, 0]; prune(s); }
  g[k][FIELDS.indexOf(field)] += n;
  saveSoon();
}

// Branche les compteurs sur un client qui demarre. Les evenements absents (intent manquant) restent a 0.
function attach(sub, client) {
  const id = String(sub.id);
  client.on('guildMemberAdd', m => { if (!m.user?.bot) bump(id, m.guild?.id, 'joins'); });
  client.on('guildMemberRemove', m => { if (!m.user?.bot) bump(id, m.guild?.id, 'leaves'); });
  client.on('messageCreate', m => { if (m.guildId && !m.author?.bot && !m.webhookId) bump(id, m.guildId, 'messages'); });
  client.on('guildBanAdd', b => bump(id, b.guild?.id, 'bans'));
  client.on('guildMemberUpdate', (before, after) => {
    const was = before?.communicationDisabledUntilTimestamp || 0;
    const now = after?.communicationDisabledUntilTimestamp || 0;
    if (now > Date.now() && now !== was && was < Date.now()) bump(id, after.guild?.id, 'timeouts');
  });
  client.on('guildAuditLogEntryCreate', (entry, guild) => { if (entry?.action === KICK) bump(id, guild?.id, 'kicks'); });
}

// Les N derniers jours d'un serveur, du plus ancien au plus recent, jours vides compris.
function series(subId, guildId, days = 7) {
  const n = Math.min(KEEP_DAYS, Math.max(1, parseInt(days, 10) || 7));
  const g = load()[String(subId)]?.[String(guildId)] || {};
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = dayKey(Date.now() - i * 86400000);
    const row = g[date] || [0, 0, 0, 0, 0, 0];
    out.push({ date, ...Object.fromEntries(FIELDS.map((f, j) => [f, row[j] || 0])) });
  }
  const totals = Object.fromEntries(FIELDS.map(f => [f, out.reduce((a, r) => a + r[f], 0)]));
  const known = Object.keys(g).sort();
  return { days: out, totals, since: known[0] || null };
}

function forget(subId) {
  const d = load();
  if (d[String(subId)]) { delete d[String(subId)]; saveSoon(); }
}

module.exports = { attach, series, bump, forget, dayKey, FIELDS, KEEP_DAYS, _flush: writeNow, _reset: () => { db = {}; } };
