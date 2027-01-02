// Garde la mémoire basse : moins de messages retenus par bot, et un grand ménage quand le VPS se remplit.
const fs = require('fs');
const os = require('os');
const v8 = require('v8');
const vm = require('vm');
const { Options } = require('discord.js');

const MESSAGES = 50;          // par salon, au lieu de 200 : assez pour les journaux de messages supprimés
const KEEP = 12 * 3600;       // s : au-delà, un message est oublié
const KEEP_FULL = 15 * 60;    // s : pendant un ménage

const clients = new Set();    // WeakRef : un bot arrêté ne doit pas rester en mémoire à cause de cette liste

// Réglages à donner à new Client().
function options() {
  return {
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: MESSAGES }),
    sweepers: { ...Options.DefaultSweeperSettings, messages: { interval: 1800, lifetime: KEEP } }
  };
}
function track(client) {
  for (const r of clients) if (!r.deref()) clients.delete(r);
  clients.add(new WeakRef(client));
}

// Les comptes de tous les bots de ce processus (manager, bots vendus, bots donnés).
const ids = () => [...clients].map(r => r.deref()?.user?.id).filter(Boolean);

let gc = null;
function collect() {
  try {
    if (!gc) { v8.setFlagsFromString('--expose-gc'); gc = vm.runInNewContext('gc'); }
    gc();
  } catch {}
}

// Oublie les vieux messages de tous les bots, puis rend la mémoire. Renvoie les octets libérés.
function clean() {
  const before = process.memoryUsage().rss;
  const limit = Date.now() - KEEP_FULL * 1000;
  for (const r of clients) {
    const c = r.deref();
    if (!c?.isReady?.()) continue;
    try { c.sweepers.sweepMessages(m => (m.editedTimestamp || m.createdTimestamp) < limit); } catch {}
  }
  collect();
  return Math.max(0, before - process.memoryUsage().rss);
}

const read = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
// Hébergé dans un conteneur (Pterodactyl, Docker) : la mémoire affichée par le système est celle de toute la machine,
// partagée avec d'autres clients. Seule notre part compte.
const boxed = () => fs.existsSync('/.dockerenv') || (process.platform === 'linux' && !/^(systemd|init)$/.test(read('/proc/1/comm') || 'init'));
// La mémoire à laquelle on a droit, en octets, ou null si l'hébergeur ne la dit pas.
function limit() {
  const all = os.totalmem();
  const found = [process.constrainedMemory?.(), read('/sys/fs/cgroup/memory.max'), read('/sys/fs/cgroup/memory/memory.limit_in_bytes'), Number(process.env.SERVER_MEMORY) * 1048576]
    .map(Number).filter(n => n > 0 && n < all);
  return found.length ? Math.min(...found) : boxed() ? null : all;
}
// { used, total, percent } : `total` et `percent` sont null si la limite n'est pas connue.
function state() {
  const total = limit();
  if (total === os.totalmem()) {
    // MemAvailable compte le cache que Linux peut libérer : plus juste que la mémoire « libre ».
    const free = Number(/MemAvailable:\s+(\d+)/.exec(read('/proc/meminfo'))?.[1]) * 1024 || os.freemem();
    return { used: total - free, total, percent: Math.round(100 * (1 - free / total)) };
  }
  const used = top(Infinity).reduce((n, x) => n + x.rss, 0) || process.memoryUsage().rss;
  return { used, total, percent: total ? Math.min(100, Math.round(100 * used / total)) : null };
}

// Les programmes qui prennent le plus de mémoire. Seulement ceux que le manager a le droit de voir.
function top(n = 5) {
  const sum = new Map();
  let ids = [];
  try { ids = fs.readdirSync('/proc').filter(x => /^\d+$/.test(x)); } catch {}
  for (const id of ids) {
    try {
      const t = fs.readFileSync(`/proc/${id}/status`, 'utf8');
      const rss = Number(/VmRSS:\s+(\d+)/.exec(t)?.[1] || 0) * 1024;
      const name = Number(id) === process.pid ? 'Manager et tous les bots' : /Name:\s+(.+)/.exec(t)?.[1] || '?';
      const known = sum.get(name) || { name, rss: 0, count: 0 };
      known.rss += rss; known.count++;
      sum.set(name, known);
    } catch {}
  }
  return [...sum.values()].filter(x => x.rss > 0).sort((a, b) => b.rss - a.rss).slice(0, n);
}

const mo = n => n >= 1e9 ? `${(n / 1e9).toFixed(1).replace('.', ',')} Go` : `${Math.round(n / 1e6)} Mo`;
const report = n => top(n).map(x => `- **${x.name.replace(/[*_`~|\\]/g, '')}**${x.count > 1 ? ` (${x.count})` : ''} : ${mo(x.rss)}`).join('\n');

module.exports = { options, track, ids, clean, state, limit, boxed, top, report, mo };
