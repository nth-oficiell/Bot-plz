// Surveillance : console en mémoire, redémarrage automatique, alertes et santé des bots.
const os = require('os');
const util = require('util');
const { data } = require('./db');
const config = require('../config');
const runner = require('./runner');

const lines = [];
const redact = s => s.replace(/[\w-]{23,28}\.[\w-]{6}\.[\w-]{27,}/g, '[token masqué]')
  .replace(/(https:\/\/discord(?:app)?\.com\/api\/webhooks\/)\S+/g, '$1[masqué]')
  .replace(/\b(gh[pousr]_\w{20,}|github_pat_\w{20,})/g, '[clé masquée]');
for (const level of ['log', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => {
    original(...args);
    lines.push({ at: Date.now(), level, text: redact(util.format(...args)).slice(0, 500) });
    if (lines.length > 300) lines.shift();
  };
}

const watch = new Map(); // id -> { strikes, fails, gen }
const eligible = s => s && s.token && !s.expired && !s.suspended && !s.disabled;

async function alert(manager, sub, message) {
  for (const id of new Set([sub.ownerId, ...(config.ownerIds || [])])) {
    try { await (await manager.users.fetch(String(id))).send({ content: message, allowedMentions: { parse: [] } }); } catch {}
  }
}

async function check(manager) {
  for (const sub of data.subs) {
    const client = runner.get(sub.id);
    let w = watch.get(sub.id);
    if (!eligible(sub) || client?.isReady()) { watch.delete(sub.id); continue; }
    // Un arrêt ou un démarrage fait ailleurs annule la surveillance.
    if (w?.gen !== undefined && w.gen !== runner.generation(sub.id)) { watch.delete(sub.id); w = null; }
    if (!client && !w?.fails) continue; // arrêté volontairement
    if (!w) watch.set(sub.id, (w = { strikes: 0, fails: 0 }));
    if (++w.strikes < 3 || w.fails >= 3) continue; // 3 minutes hors ligne, 3 essais maximum
    w.strikes = 0;
    console.warn(`[surveillance] redémarrage du bot ${sub.id} (essai ${w.fails + 1}/3)`);
    const result = await runner.start(sub);
    w.gen = runner.generation(sub.id);
    if (result.ok) watch.delete(sub.id);
    else if (++w.fails === 3) await alert(manager, sub, `Le bot n°${sub.id} (**${sub.product}**) est hors ligne après 3 redémarrages automatiques. Vérifie-le sur le panneau.`);
    else w.strikes = 2; // nouvel essai à la prochaine minute
  }
}

let timer = null;
let busy = false;
function start(manager) {
  if (timer) return;
  timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await check(manager); } catch (e) { console.error('[surveillance]', e); } finally { busy = false; }
  }, 60 * 1000);
  timer.unref?.();
}

function payload(uid, isOwner) {
  const bots = data.subs.filter(s => isOwner || String(s.ownerId) === String(uid)).map(s => {
    const c = runner.get(s.id);
    const up = Boolean(c?.isReady());
    return { id: s.id, name: s.name || s.product, up, uptime: up ? c.uptime : 0, ping: up ? Math.max(0, Math.round(c.ws.ping)) : null };
  });
  if (!isOwner) return { bots };
  const cpu = process.cpuUsage();
  return {
    bots,
    lines,
    process: {
      ram: Math.round(process.memoryUsage().rss / 1048576),
      cpu: Math.round((cpu.user + cpu.system) / 10000 / process.uptime() / os.cpus().length * 10) / 10,
      uptime: process.uptime() * 1000,
    },
  };
}

module.exports = { start, payload };
