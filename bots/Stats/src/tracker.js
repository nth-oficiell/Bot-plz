// Collecte de l'activité, jour par jour (heure de Paris).
// data/stats.json : { guilds: { <gid>: {
//   days:   { "2026-12-26": { u: { uid: [msgs, secVocal, secStream] }, c: { cid: [msgs, sec] }, uc: { uid: { cid: [msgs, sec] } },
//             h: [24 msgs], uh: { uid: [24 msgs] }, chh: { cid: [24 msgs] }, chv: { cid: [24 min] },
//             p: { "a|b": [réponses a>b, réponses b>a, mentions a>b, mentions b>a, secVocalEnsemble] }, j: arrivées, l: départs, n: membres, vmax: vocal simultané } },
//   months: { "2026-12": { u: { uid: [msgs, sec, stream, joursActifs] }, uc: { uid: { cid: [msgs, sec] } } } },
//   tot:    { uid: [msgs, sec, stream] },
//   rec:    { uid: { voice: [sec, jour] } }, srec: { vmax: [n, jour] },
//   sess:   { uid: [[début, fin, cid], ...10 dernières] } } } }
const fs = require('fs');
const path = require('path');
const botconfig = require('./botconfig');

const KEEP_DAYS = 90;
const FILE = () => path.join(botconfig.dataDir(), 'stats.json');
let db = null, dirty = false, timer = null, savedAt = 0;
const recent = new Map(); // gid -> horodatages des messages des 10 dernières minutes
const open = new Map();   // `${gid}:${uid}` -> { start, cid } : session vocale en cours

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch (e) {
    db = {};
    // Fichier abîmé : on le garde de côté, la prochaine sauvegarde l’écraserait.
    if (e.code !== 'ENOENT') {
      console.error('[stats] données illisibles, copie gardée :', e.message);
      try { fs.renameSync(FILE(), `${FILE()}.abime-${Date.now()}`); } catch {}
    }
  }
  if (!db.guilds) db.guilds = {};
  // Anciennes données (avant les cumuls) : on reconstruit cumuls et mois à partir des jours gardés.
  for (const g of Object.values(db.guilds)) {
    if (g.tot) continue;
    g.tot = {}; g.months = {};
    for (const [k, d] of Object.entries(g.days || {})) {
      const m = g.months[k.slice(0, 7)] || (g.months[k.slice(0, 7)] = { u: {}, uc: {} });
      for (const [uid, a] of Object.entries(d.u || {})) {
        const T = g.tot[uid] || (g.tot[uid] = [0, 0, 0]), M = m.u[uid] || (m.u[uid] = [0, 0, 0, 0]);
        T[0] += a[0] || 0; T[1] += a[1] || 0; M[0] += a[0] || 0; M[1] += a[1] || 0; M[3]++;
      }
      for (const [uid, chans] of Object.entries(d.uc || {})) for (const [cid, a] of Object.entries(chans)) {
        const o = (m.uc[uid] ||= {})[cid] || (m.uc[uid][cid] = [0, 0]); o[0] += a[0] || 0; o[1] += a[1] || 0;
      }
    }
  }
  return db;
}
// Le fichier en morceaux. Un jour ou un mois passé ne change plus : son texte n'est calculé qu'une fois.
// Avant, tout était réécrit d'un coup chaque minute, et les autres bots attendaient pendant ce temps.
const texts = new WeakMap();
function* pieces() {
  const today = dayKey(), now = { days: today, months: today.slice(0, 7) };
  const text = (o, done) => {
    if (!done) return JSON.stringify(o);
    let t = texts.get(o);
    if (!t) texts.set(o, t = JSON.stringify(o));
    return t;
  };
  const { guilds, ...rest } = db;
  yield `${JSON.stringify(rest).slice(0, -1)}${Object.keys(rest).length ? ',' : ''}"guilds":{`;
  let g1 = '';
  for (const [gid, { days, months, ...g }] of Object.entries(guilds)) {
    yield `${g1}${JSON.stringify(gid)}:${JSON.stringify(g).slice(0, -1)}${Object.keys(g).length ? ',' : ''}`;
    for (const [name, all] of [['days', days], ['months', months]]) {
      let first = `"${name}":{`;
      for (const [k, o] of Object.entries(all || {})) { yield `${first}${JSON.stringify(k)}:${text(o, k < now[name])}`; first = ','; }
      yield `${first === ',' ? '' : first}}${name === 'days' ? ',' : '}'}`;
    }
    g1 = ',';
  }
  yield '}}';
}
let run = 0, writing = false;
// En arrière-plan, un morceau après l'autre.
async function save() {
  if (!dirty || !db || writing) return;
  dirty = false; writing = true;
  const f = FILE(), mine = run;
  try {
    await fs.promises.writeFile(`${f}.tmp`, (async function* () { for (const p of pieces()) { yield p; await new Promise(setImmediate); } })());
    if (mine === run) { fs.renameSync(`${f}.tmp`, f); savedAt = Date.now(); } else fs.rmSync(`${f}.tmp`, { force: true });
  } catch (e) { dirty = true; console.error('[stats] sauvegarde', e.message); }
  writing = false;
}
// Tout de suite, juste avant un arrêt ou un redémarrage : la dernière minute n'est plus perdue.
function flush() {
  const cur = require.cache[__filename];
  if (cur && cur !== module) { flushHooks.delete(flush); return; }
  if (!db || !(dirty || writing)) return;
  dirty = false; run++;
  const f = FILE();
  try { fs.writeFileSync(`${f}.fin`, [...pieces()].join('')); fs.renameSync(`${f}.fin`, f); savedAt = Date.now(); } catch (e) { console.error('[stats] sauvegarde', e.message); }
}
const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

const fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' });
// Appelées plusieurs fois par message : le résultat est gardé pour la minute en cours.
const perMinuteOf = fn => { let at = -1, v; return (t = Date.now()) => { const m = Math.floor(t / 60000); if (m !== at) { v = fn(t); at = m; } return v; }; };
const dayKey = perMinuteOf(t => fmtDay.format(new Date(t)));
const hourOf = perMinuteOf(t => Number(fmtHour.format(new Date(t))) % 24);
// Les n derniers jours, du plus ancien à aujourd'hui (decal : en remontant de n jours de plus).
function lastDays(n, now = Date.now(), decal = 0) {
  const out = [], noon = Date.parse(`${dayKey(now)}T12:00:00Z`); // depuis midi : un changement d'heure ne saute ni ne double un jour
  for (let k = n - 1 + decal; k >= decal; k--) out.push(dayKey(noon - k * 86400000));
  return [...new Set(out)];
}

const G = gid => { const g = load().guilds[gid] || (load().guilds[gid] = {}); g.days ||= {}; g.months ||= {}; g.tot ||= {}; g.rec ||= {}; g.srec ||= {}; g.sess ||= {}; return g; };
function day(gid, key = dayKey()) {
  const d = G(gid).days[key] || (G(gid).days[key] = { u: {}, c: {}, uc: {} });
  d.h ||= Array(24).fill(0); d.uh ||= {}; d.chh ||= {}; d.chv ||= {}; d.p ||= {};
  return d;
}
const month = gid => { const k = dayKey().slice(0, 7); const m = G(gid).months[k] || (G(gid).months[k] = { u: {}, uc: {} }); return m; };
const bump = (obj, k, i, n, len = 2) => { const a = obj[k] || (obj[k] = Array(len).fill(0)); while (a.length < len) a.push(0); a[i] += n; };
const hours = (obj, k) => obj[k] || (obj[k] = Array(24).fill(0));

// i : 0 messages, 1 vocal (secondes), 2 stream (secondes, sans salon).
function add(gid, uid, cid, i, n) {
  const g = G(gid), d = day(gid), m = month(gid);
  const first = !d.u[uid];
  bump(d.u, uid, i, n, 3);
  bump(g.tot, uid, i, n, 3);
  bump(m.u, uid, i, n, 4);
  if (first) m.u[uid][3]++;
  if (cid && i < 2) {
    bump(d.c, cid, i, n);
    bump(d.uc[uid] || (d.uc[uid] = {}), cid, i, n);
    bump(m.uc[uid] || (m.uc[uid] = {}), cid, i, n);
  }
  dirty = true;
}
const pairKey = (a, b) => (a < b ? [`${a}|${b}`, 0] : [`${b}|${a}`, 1]);
function pair(gid, from, to, kind) { // kind 0 réponse, 1 mention
  if (!to || from === to) return;
  const [k, flip] = pairKey(from, to);
  bump(day(gid).p, k, kind * 2 + flip, 1, 5);
  dirty = true;
}

function onMessage(message) {
  if (!message.guild || message.author?.bot || message.system) return;
  const gid = message.guild.id, uid = message.author.id, cid = message.channel.id, h = hourOf(message.createdTimestamp);
  add(gid, uid, cid, 0, 1);
  const d = day(gid);
  d.h[h]++; hours(d.uh, uid)[h]++; hours(d.chh, cid)[h]++;
  const r = recent.get(gid) || []; r.push(Date.now()); while (r.length && r[0] < Date.now() - 600000) r.shift(); recent.set(gid, r);
  const replied = message.mentions?.repliedUser;
  if (replied && !replied.bot) pair(gid, uid, replied.id, 0);
  for (const u of message.mentions?.users?.values() || []) if (!u.bot && u.id !== replied?.id) pair(gid, uid, u.id, 1);
}

function onJoin(member) { if (!member.user.bot) { day(member.guild.id).j = (day(member.guild.id).j || 0) + 1; dirty = true; } }
function onLeave(member) { if (!member.user?.bot) { day(member.guild.id).l = (day(member.guild.id).l || 0) + 1; dirty = true; } }

function closeSession(gid, uid, end = Date.now()) {
  const k = `${gid}:${uid}`, s = open.get(k);
  if (!s) return;
  open.delete(k);
  const sec = Math.round((end - s.start) / 1000);
  if (sec < 60) return;
  const g = G(gid), list = g.sess[uid] || (g.sess[uid] = []);
  list.push([s.start, end, s.cid]); if (list.length > 10) list.shift();
  const r = g.rec[uid] || (g.rec[uid] = {});
  if (!r.voice || sec > r.voice[0]) r.voice = [sec, dayKey(s.start)];
  dirty = true;
}
function onVoice(oldS, newS) {
  if (newS.member?.user?.bot) return;
  const gid = newS.guild.id, uid = newS.id;
  if (oldS.channelId && oldS.channelId !== newS.channelId) closeSession(gid, uid);
  if (newS.channelId && newS.channelId !== newS.guild.afkChannelId && !open.has(`${gid}:${uid}`)) open.set(`${gid}:${uid}`, { start: Date.now(), cid: newS.channelId });
}

// Toutes les minutes : une minute de vocal pour chaque membre en vocal (pas les bots, pas le salon AFK, pas en sourdine totale).
function tick(client) {
  const h = hourOf();
  for (const guild of client.guilds.cache.values()) {
    const byChan = new Map();
    let live = 0;
    for (const vs of guild.voiceStates.cache.values()) {
      if (!vs.channelId || vs.channelId === guild.afkChannelId || vs.member?.user?.bot) continue;
      live++;
      const k = `${guild.id}:${vs.id}`;
      if (!open.has(k)) open.set(k, { start: Date.now() - 60000, cid: vs.channelId });
      if (vs.selfDeaf || vs.serverDeaf) continue;
      add(guild.id, vs.id, vs.channelId, 1, 60);
      if (vs.streaming) add(guild.id, vs.id, null, 2, 60);
      hours(day(guild.id).chv, vs.channelId)[h]++;
      (byChan.get(vs.channelId) || byChan.set(vs.channelId, []).get(vs.channelId)).push(vs.id);
    }
    // Temps passé ensemble en vocal (salons de 25 personnes au plus, pour rester léger).
    for (const ids of byChan.values()) {
      if (ids.length < 2 || ids.length > 25) continue;
      for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) bump(day(guild.id).p, pairKey(ids[a], ids[b])[0], 4, 60, 5);
    }
    const d = day(guild.id);
    if (live > (d.vmax || 0)) d.vmax = live;
    if (d.n !== guild.memberCount) { d.n = guild.memberCount; dirty = true; } // nombre de membres du jour
    const sr = G(guild.id).srec;
    if (!sr.vmax || live > sr.vmax[0]) sr.vmax = [live, dayKey()];
    // Sessions fermées sans évènement (bot redémarré pendant l'appel).
    for (const k of open.keys()) if (k.startsWith(`${guild.id}:`) && !guild.voiceStates.cache.get(k.split(':')[1])?.channelId) closeSession(guild.id, k.split(':')[1]);
  }
  prune();
}
function prune() {
  const oldest = dayKey(Date.now() - KEEP_DAYS * 86400000);
  const oldMonth = dayKey(Date.now() - 800 * 86400000).slice(0, 7);
  for (const g of Object.values(load().guilds)) {
    for (const k of Object.keys(g.days || {})) if (k < oldest) { delete g.days[k]; dirty = true; }
    for (const k of Object.keys(g.months || {})) if (k < oldMonth) { delete g.months[k]; dirty = true; }
  }
}

function start(client) {
  if (timer) clearInterval(timer);
  load();
  // Bot arrêté ou redémarré : ce minuteur doit s'arrêter, sinon il compte des membres qui ne sont plus là
  // et écrit ses vieilles données par-dessus celles du nouveau démarrage.
  const mine = timer = setInterval(() => {
    if (client.ws.destroyed) return clearInterval(mine);
    try { tick(client); } catch (e) { console.error('[stats]', e); }
    save();
  }, 60000);
  timer.unref?.();
}

// ---------- Lecture ----------
const daysOf = gid => load().guilds[gid]?.days || {};
// Totaux sur n jours ([msgs, sec, stream]). decal : la période d'avant.
function sum(gid, n, pick, decal = 0) {
  const days = daysOf(gid), out = {};
  for (const k of lastDays(n, Date.now(), decal)) {
    const d = days[k];
    if (!d) continue;
    for (const [id, a] of Object.entries(pick(d) || {})) { const o = out[id] || (out[id] = [0, 0, 0]); o[0] += a[0] || 0; o[1] += a[1] || 0; o[2] += a[2] || 0; }
  }
  return out;
}
// Dernier jour d'activité de chaque membre, sur les jours gardés, et premier jour de la collecte.
function lastSeen(gid) {
  const days = load().guilds[gid]?.days || {}, keys = Object.keys(days).sort(), out = new Map();
  for (const k of keys) for (const uid of Object.keys(days[k].u || {})) out.set(uid, k);
  return { last: out, since: keys[0] || null };
}
const users = (gid, n, decal = 0) => (n === 'all' ? (decal ? {} : { ...(load().guilds[gid]?.tot || {}) }) : sum(gid, n, d => d.u, decal));
const channels = (gid, n, decal = 0) => sum(gid, n, d => d.c, decal);
const userChannels = (gid, uid, n, decal = 0) => sum(gid, n, d => d.uc[uid], decal);
// Membres distincts par salon sur la période.
function channelPeople(gid, n) {
  const days = daysOf(gid), out = {};
  for (const k of lastDays(n)) for (const [uid, chans] of Object.entries(days[k]?.uc || {})) for (const cid of Object.keys(chans)) (out[cid] ||= new Set()).add(uid);
  return out;
}
// Membres actifs d'un salon : { uid: [msgs, sec] }.
function channelUsers(gid, cid, n) {
  const days = daysOf(gid), out = {};
  for (const k of lastDays(n)) for (const [uid, chans] of Object.entries(days[k]?.uc || {})) {
    const a = chans[cid]; if (!a) continue;
    const o = out[uid] || (out[uid] = [0, 0]); o[0] += a[0]; o[1] += a[1];
  }
  return out;
}
// Heures (24 cases) sur n jours : du serveur, d'un membre, d'un salon (msgs) ou d'un salon vocal (minutes).
function hoursOf(gid, n, { uid, cid, voice } = {}) {
  const days = daysOf(gid), out = Array(24).fill(0);
  for (const k of lastDays(n)) {
    const d = days[k]; if (!d) continue;
    const a = uid ? d.uh?.[uid] : cid ? (voice ? d.chv : d.chh)?.[cid] : d.h;
    if (a) a.forEach((v, i) => { out[i] += v; });
  }
  return out;
}
// Les 24 dernières heures d'un membre (messages).
function last24(gid, uid) {
  const days = daysOf(gid), h = hourOf();
  const today = days[dayKey()]?.uh?.[uid] || [], before = days[dayKey(Date.now() - 86400000)]?.uh?.[uid] || [];
  let n = 0; for (let i = 0; i < 24; i++) n += i <= h ? today[i] || 0 : before[i] || 0;
  return n;
}
// Une valeur par jour : [jour, msgs, sec, stream].
function series(gid, n, uid) {
  const days = daysOf(gid);
  return lastDays(n).map(k => {
    const d = days[k];
    if (!d) return [k, 0, 0, 0];
    if (uid) { const a = d.u[uid] || []; return [k, a[0] || 0, a[1] || 0, a[2] || 0]; }
    let m = 0, v = 0, s = 0; for (const a of Object.values(d.u)) { m += a[0] || 0; v += a[1] || 0; s += a[2] || 0; }
    return [k, m, v, s];
  });
}
const active = a => !!a && ((a[0] || 0) > 0 || (a[1] || 0) > 0);
function activeDays(gid, uid, n, decal = 0) {
  const days = daysOf(gid);
  return lastDays(n, Date.now(), decal).filter(k => active(days[k]?.u[uid])).length;
}
// Jours d'affilée actifs jusqu'à aujourd'hui (ou hier), et la plus longue série gardée.
function streaks(gid, test) {
  const days = daysOf(gid), s = lastDays(KEEP_DAYS);
  let best = 0, run = 0;
  for (const k of s) { if (test(days[k])) { run++; best = Math.max(best, run); } else run = 0; }
  const rev = [...s].reverse();
  let cur = 0, k = test(days[rev[0]]) ? 0 : 1;
  for (; k < rev.length && test(days[rev[k]]); k++) cur++;
  return { cur, best };
}
const streak = (gid, uid) => streaks(gid, d => active(d?.u[uid])).cur;
const userStreaks = (gid, uid) => streaks(gid, d => active(d?.u[uid]));
// Interactions par duo sur n jours : { "a|b": [r a>b, r b>a, m a>b, m b>a, sec] }.
function pairs(gid, n, decal = 0) {
  const days = daysOf(gid), out = {};
  for (const k of lastDays(n, Date.now(), decal)) for (const [p, a] of Object.entries(days[k]?.p || {})) {
    const o = out[p] || (out[p] = [0, 0, 0, 0, 0]); a.forEach((v, i) => { o[i] += v || 0; });
  }
  return out;
}
const linked = a => !!a && (a[0] + a[1] + a[2] + a[3] > 0 || a[4] >= 300); // un échange ou 5 minutes ensemble
// Flammes : jours d'affilée avec au moins une interaction, pour chaque personne liée à uid.
function flames(gid, uid) {
  const days = daysOf(gid), s = lastDays(KEEP_DAYS), out = {};
  const others = new Set();
  for (const k of s) for (const p of Object.keys(days[k]?.p || {})) { const [a, b] = p.split('|'); if (a === uid) others.add(b); else if (b === uid) others.add(a); }
  for (const o of others) {
    const key = pairKey(uid, o)[0];
    const r = streaks(gid, d => linked(d?.p?.[key]));
    if (r.best) out[o] = r;
  }
  return out;
}
const flameOf = (gid, a, b) => { const key = pairKey(a, b)[0]; return streaks(gid, d => linked(d?.p?.[key])); };
function since(gid) {
  const keys = Object.keys(daysOf(gid)).sort();
  return keys[0] || null;
}
const months = gid => load().guilds[gid]?.months || {};
const total = gid => load().guilds[gid]?.tot || {};
const records = (gid, uid) => load().guilds[gid]?.rec?.[uid] || {};
const serverRecords = gid => load().guilds[gid]?.srec || {};
function sessions(gid, uid) {
  const list = [...(load().guilds[gid]?.sess?.[uid] || [])];
  const s = open.get(`${gid}:${uid}`);
  if (s) list.push([s.start, null, s.cid]);
  return list.reverse();
}
const joins = (gid, n, decal = 0) => lastDays(n, Date.now(), decal).reduce((a, k) => [a[0] + (daysOf(gid)[k]?.j || 0), a[1] + (daysOf(gid)[k]?.l || 0)], [0, 0]);
// Membres, arrivées et départs par jour : [{ day, n, j, l }]. Les jours d'avant la collecte sont retrouvés
// avec la date d'arrivée des membres encore présents ; les départs, eux, ne se retrouvent pas.
function growth(guild, n) {
  const days = daysOf(guild.id), keys = lastDays(n);
  const from = Object.keys(days).filter(k => days[k].n !== undefined || days[k].j !== undefined || days[k].l !== undefined).sort()[0] || dayKey();
  const joined = {};
  if (guild.members.cache.size >= guild.memberCount * 0.9) {
    for (const m of guild.members.cache.values()) if (m.joinedTimestamp && !m.user?.bot) { const k = dayKey(m.joinedTimestamp); joined[k] = (joined[k] || 0) + 1; }
  }
  const out = keys.map(k => ({ day: k, n: days[k]?.n, j: k > from ? days[k]?.j || 0 : Math.max(days[k]?.j || 0, joined[k] || 0), l: days[k]?.l || 0 }));
  // En remontant depuis aujourd'hui : la veille = le jour, moins les arrivées, plus les départs.
  let now = guild.memberCount;
  for (let i = out.length - 1; i >= 0; i--) {
    if (i === out.length - 1) out[i].n = now; else if (out[i].n === undefined) out[i].n = Math.max(0, now);
    now = out[i].n - out[i].j + out[i].l;
  }
  return { list: out, from };
}
const perMinute = gid => { const r = (recent.get(gid) || []).filter(x => x > Date.now() - 300000); return r.length / 5; };
const state = gid => ({ since: since(gid), days: Object.keys(daysOf(gid)).length, members: Object.keys(total(gid)).length, savedAt, open: [...open.keys()].filter(k => k.startsWith(`${gid}:`)).length });
const day0 = (gid, key) => daysOf(gid)[key];

module.exports = {
  lastSeen,
  onMessage, onJoin, onLeave, onVoice, start, save,
  users, channels, userChannels, channelPeople, channelUsers, hoursOf, last24, series, activeDays, streak, userStreaks,
  pairs, pairKey, flames, flameOf, linked, since, months, total, records, serverRecords, sessions, joins, growth, perMinute, state, day0,
  lastDays, dayKey, KEEP_DAYS, _db: () => load(), _add: add,
};
