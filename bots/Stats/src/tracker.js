// Compte les messages et le temps en vocal, jour par jour (heure de Paris), par membre et par salon.
// data/stats.json : { guilds: { <gid>: { days: { "2026-12-26": { u: { <uid>: [msgs, secondes] }, c: { <cid>: [..] }, uc: { <uid>: { <cid>: [..] } } } } } } }
const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

const KEEP_DAYS = 60;
const FILE = () => path.join(botconfig.dataDir(), 'stats.json');
let db = null, dirty = false, timer = null;

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch { db = {}; }
  if (!db.guilds) db.guilds = {};
  return db;
}
function save() {
  if (!dirty || !db) return;
  dirty = false;
  const f = FILE();
  try { fs.writeFileSync(`${f}.tmp`, JSON.stringify(db)); fs.renameSync(`${f}.tmp`, f); } catch (e) { console.error('[stats] sauvegarde', e.message); }
}

const fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = (t = Date.now()) => fmtDay.format(new Date(t));
// Les n derniers jours, du plus ancien à aujourd'hui.
function lastDays(n, now = Date.now()) {
  const out = [];
  for (let k = n - 1; k >= 0; k--) out.push(dayKey(now - k * 86400000));
  return [...new Set(out)];
}

function day(gid, key = dayKey()) {
  const g = load().guilds[gid] || (load().guilds[gid] = { days: {} });
  return g.days[key] || (g.days[key] = { u: {}, c: {}, uc: {} });
}
const bump = (obj, k, i, n) => { const a = obj[k] || (obj[k] = [0, 0]); a[i] += n; };
function add(gid, uid, cid, i, n) {
  const d = day(gid);
  bump(d.u, uid, i, n);
  bump(d.c, cid, i, n);
  bump(d.uc[uid] || (d.uc[uid] = {}), cid, i, n);
  dirty = true;
}

function onMessage(message) {
  if (!message.guild || message.author?.bot || message.system) return;
  add(message.guild.id, message.author.id, message.channel.id, 0, 1);
}

// Toutes les minutes : une minute de vocal pour chaque membre en vocal (pas les bots, pas le salon AFK).
function tick(client) {
  for (const guild of client.guilds.cache.values()) {
    for (const vs of guild.voiceStates.cache.values()) {
      if (!vs.channelId || vs.channelId === guild.afkChannelId || vs.member?.user?.bot) continue;
      add(guild.id, vs.id, vs.channelId, 1, 60);
    }
  }
  prune();
}
function prune() {
  const oldest = dayKey(Date.now() - KEEP_DAYS * 86400000);
  for (const g of Object.values(load().guilds)) for (const k of Object.keys(g.days)) if (k < oldest) { delete g.days[k]; dirty = true; }
}

function start(client) {
  if (timer) clearInterval(timer);
  load();
  timer = setInterval(() => { try { tick(client); save(); } catch (e) { console.error('[stats]', e); } }, 60000);
  timer.unref?.();
}

// Totaux sur les n derniers jours.
function sum(gid, n, pick) {
  const days = load().guilds[gid]?.days || {};
  const out = {};
  for (const k of lastDays(n)) {
    const d = days[k];
    if (!d) continue;
    for (const [id, [m, v]] of Object.entries(pick(d) || {})) { const a = out[id] || (out[id] = [0, 0]); a[0] += m; a[1] += v; }
  }
  return out;
}
const users = (gid, n) => sum(gid, n, d => d.u);
const channels = (gid, n) => sum(gid, n, d => d.c);
const userChannels = (gid, uid, n) => sum(gid, n, d => d.uc[uid]);
// Une valeur par jour (n derniers jours) : [msgs, secondes].
function series(gid, n, uid) {
  const days = load().guilds[gid]?.days || {};
  return lastDays(n).map(k => {
    const d = days[k];
    if (!d) return [k, 0, 0];
    if (uid) { const a = d.u[uid] || [0, 0]; return [k, a[0], a[1]]; }
    let m = 0, v = 0; for (const a of Object.values(d.u)) { m += a[0]; v += a[1]; }
    return [k, m, v];
  });
}
// Jours d'affilée avec au moins un message ou une minute de vocal, jusqu'à aujourd'hui (ou hier).
function streak(gid, uid) {
  const days = load().guilds[gid]?.days || {};
  const s = lastDays(KEEP_DAYS).reverse();
  let n = 0, k = 0;
  const on = key => { const a = days[key]?.u[uid]; return !!a && (a[0] > 0 || a[1] > 0); };
  if (!on(s[0])) k = 1; // aujourd'hui pas encore actif : la série d'hier compte encore
  for (; k < s.length && on(s[k]); k++) n++;
  return n;
}
function since(gid) {
  const keys = Object.keys(load().guilds[gid]?.days || {}).sort();
  return keys[0] || null;
}

module.exports = { onMessage, start, save, users, channels, userChannels, series, streak, since, lastDays, dayKey, _db: () => load(), _add: add };
