// Surveillance : console en mémoire, redémarrage automatique, alertes et santé des bots.
const os = require('os');
const { monitorEventLoopDelay } = require('perf_hooks');
const util = require('util');
const { data } = require('./db');
const config = require('../config');
const runner = require('./runner');
const alerts = require('./alerts');

const lines = [];
const redact = s => s.replace(/[\w-]{23,28}\.[\w-]{6}\.[\w-]{27,}/g, '[token masqué]')
  .replace(/(https:\/\/discord(?:app)?\.com\/api\/webhooks\/)\S+/g, '$1[masqué]')
  .replace(/\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/g, '[clé masquée]');
// Tous les bots écrivent dans la même console : la pile d'appels dit quel dossier Buyer/<n°> a parlé.
const FOLDER = new RegExp(`[\\\\/]${String(config.buyerFolder || 'Buyer').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\\\/](\\d+)[\\\\/]`);
function botOf(text) {
  const named = /^\[bot (\d+)\]/.exec(text);
  if (named) return Number(named[1]);
  const keep = Error.stackTraceLimit;
  Error.stackTraceLimit = 12;
  const m = FOLDER.exec(new Error().stack || '');
  Error.stackTraceLimit = keep;
  return m ? Number(m[1]) : null;
}
for (const level of ['log', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    original(...args);
    const text = util.format(...args);
    lines.push({ at: Date.now(), level, text: redact(text).slice(0, 500), bot: botOf(text) });
    if (lines.length > 600) lines.shift();
  };
}

const watch = new Map(); // id -> { strikes, fails, gen }
const eligible = s => s && s.token && !s.expired && !s.suspended && !s.disabled;

const down = new Set(); // bots dont la chute a été annoncée
// Le site écarte aussi ces bots : pour eux, seulement le message après trois essais, comme avant.
const { BLOCKED } = require('./botsettings');

async function revive(sub, w) {
  console.warn(`[surveillance] redémarrage du bot ${sub.id} (essai ${w.fails + 1}/3)`);
  const result = await runner.start(sub);
  w.gen = runner.generation(sub.id);
  if (result.ok) { watch.delete(sub.id); return false; }
  w.fails++;
  if (w.fails < 3) w.strikes = 2; // nouvel essai à la prochaine minute
  if (down.has(sub.id) || w.fails < (BLOCKED.has(sub.product) ? 3 : 1)) return false;
  down.add(sub.id);
  return true;
}

async function check(manager) {
  const back = [], late = [];
  for (const sub of data.subs) {
    const client = runner.get(sub.id);
    let w = watch.get(sub.id);
    if (client?.isReady()) { watch.delete(sub.id); if (down.delete(sub.id) && !BLOCKED.has(sub.product)) back.push(sub); continue; }
    if (!eligible(sub)) { watch.delete(sub.id); down.delete(sub.id); continue; }
    // Un arrêt ou un démarrage fait ailleurs annule la surveillance.
    if (w?.gen !== undefined && w.gen !== runner.generation(sub.id)) { watch.delete(sub.id); w = null; }
    if (!client && !runner.generation(sub.id)) continue; // le manager vient de démarrer : son tour n'est pas encore venu
    if (!w) watch.set(sub.id, (w = { strikes: 0, fails: 0 }));
    if (++w.strikes < 3 || w.fails >= 3) continue; // 3 minutes hors ligne, 3 essais maximum
    w.strikes = 0;
    late.push([sub, w]);
  }
  for (const id of down) if (!data.subs.some(s => s.id === id)) down.delete(id);
  // Plusieurs à la fois : si tout tombe, l'alerte part quand même vite.
  const fallen = [];
  await Promise.all(Array.from({ length: Math.min(6, late.length) }, async () => {
    while (late.length) { const [sub, w] = late.shift(); if (await revive(sub, w)) fallen.push(sub); }
  }));
  await alerts.notify(manager, 'back', back);
  await alerts.notify(manager, 'down', fallen);
}

// ------------------------------- mesures en direct -------------------------------
// Un point toutes les 5 s, 15 minutes gardées en mémoire.
const SAMPLE_MS = 5000;
const KEEP = 180;
const history = [];              // { at, ram, heap, cpu, lag, free }
const bots = new Map();          // id -> { client, count, points: [{ at, ping, events }] }
const MB = 1048576;
const round1 = n => Math.round(n * 10) / 10;
let loop = null;
let last = null;

const push = (list, item) => { list.push(item); if (list.length > KEEP) list.shift(); };

// Limite de mémoire de l'hébergement si elle existe (conteneur), sinon la RAM de la machine.
function ramLimit() {
  const total = os.totalmem();
  const limit = typeof process.constrainedMemory === 'function' ? process.constrainedMemory() : 0;
  return limit && limit < total ? limit : total;
}

function sample() {
  const now = Date.now();
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  const spent = last ? (cpu.user + cpu.system - last.cpu) / 1000 : 0; // ms de calcul depuis le dernier point
  const elapsed = last ? now - last.at : 0;
  last = { at: now, cpu: cpu.user + cpu.system };
  const lag = loop ? Math.max(0, loop.mean / 1e6 - 20) : 0; // 20 ms = pas de mesure de l'horloge
  loop?.reset();
  if (elapsed > 0) {
    push(history, {
      at: now, ram: Math.round(mem.rss / MB), heap: Math.round(mem.heapUsed / MB),
      cpu: round1(spent / elapsed * 100), lag: Number.isFinite(lag) ? round1(lag) : 0,
    });
  }
  const seen = new Set();
  for (const s of data.subs) {
    const c = runner.get(s.id);
    if (!c) continue;
    seen.add(s.id);
    let b = bots.get(s.id);
    if (!b || b.client !== c) {
      if (b) b.client.off?.('raw', b.onRaw);
      const entry = { client: c, count: 0, points: b ? b.points : [] };
      entry.onRaw = () => { entry.count++; };
      c.on?.('raw', entry.onRaw);
      bots.set(s.id, (b = entry));
      continue; // premier point complet à la mesure suivante
    }
    const up = Boolean(c.isReady?.());
    push(b.points, { at: now, ping: up && c.ws.ping >= 0 ? Math.round(c.ws.ping) : null, events: b.count });
    b.count = 0;
  }
  for (const [id, b] of bots) if (!seen.has(id)) { b.client.off?.('raw', b.onRaw); bots.delete(id); }
}

// Événements reçus de Discord pendant la dernière minute.
const perMinute = points => (points || []).filter(p => p.at > Date.now() - 60000).reduce((n, p) => n + p.events, 0);

function botPerf(id) {
  const c = runner.get(id);
  const up = Boolean(c?.isReady?.());
  const points = bots.get(id)?.points || [];
  const guilds = up ? [...c.guilds.cache.values()] : [];
  return {
    up,
    uptime: up ? c.uptime : 0,
    ping: up && c.ws.ping >= 0 ? Math.round(c.ws.ping) : null,
    events: perMinute(points),
    guilds: guilds.length,
    members: guilds.reduce((n, g) => n + (Number(g.memberCount) || 0), 0),
    points,
  };
}

let timer = null;
let sampler = null;
let busy = false;
function start(manager) {
  if (timer) return;
  alerts.wakeUp(manager).catch(e => console.error('[alertes]', e.message));
  require('./backups').start(manager);
  timer = setInterval(async () => {
    alerts.beat();
    if (busy) return;
    busy = true;
    try { await check(manager); } catch (e) { console.error('[surveillance]', e); } finally { busy = false; }
  }, 60 * 1000);
  timer.unref?.();
  loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  sample();
  sampler = setInterval(() => { try { sample(); } catch (e) { console.error('[mesures]', e.message); } }, SAMPLE_MS);
  sampler.unref?.();
}

function payload(uid, isOwner) {
  const list = data.subs.filter(s => isOwner || String(s.ownerId) === String(uid)).map(s => {
    const { points, ...perf } = botPerf(s.id);
    return { id: s.id, name: s.name || s.product, product: s.product, avatar: runner.get(s.id)?.user?.displayAvatarURL?.({ extension: 'png', size: 128 }) || s.avatar || null, ...perf };
  });
  if (!isOwner) return { bots: list };
  const now = history[history.length - 1];
  return {
    bots: list,
    lines: lines.slice(-300).map(({ bot, ...l }) => l),
    process: {
      ram: now?.ram ?? Math.round(process.memoryUsage().rss / MB),
      heap: now?.heap ?? 0,
      ramLimit: Math.round(ramLimit() / MB),
      cpu: now?.cpu ?? 0,
      cores: os.cpus().length,
      lag: now?.lag ?? 0,
      uptime: process.uptime() * 1000,
      node: process.version,
      history,
    },
  };
}

const linesOf = id => lines.filter(l => l.bot === Number(id)).slice(-200).map(({ bot, ...l }) => l);

module.exports = { start, check, payload, botPerf, sample, linesOf, redact };
