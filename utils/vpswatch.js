// Pour Mélanie : alerte quand le VPS est presque plein, et résumé de la semaine en MP chaque lundi matin.
const fs = require('fs');
const os = require('os');
const { data, save } = require('./db');
const alerts = require('./alerts');

const FULL = 90; // % : on prévient
const OK = 85;   // % : on peut prévenir de nouveau la prochaine fois
const warned = { disk: false, mem: false };

function usage() {
  let disk = null;
  try { const s = fs.statfsSync('/'); disk = Math.round(100 * (1 - s.bavail / s.blocks)); } catch {}
  // MemAvailable compte le cache que Linux peut libérer : plus juste que la mémoire « libre ».
  let free = os.freemem();
  try { const m = /MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8')); if (m) free = Number(m[1]) * 1024; } catch {}
  const mem = Math.round(100 * (1 - free / os.totalmem()));
  return { disk, mem };
}

async function check(client) {
  const u = usage();
  for (const [k, label] of [['disk', 'Le disque'], ['mem', 'La mémoire']]) {
    const v = u[k];
    if (v === null) continue;
    if (v >= FULL && !warned[k]) { warned[k] = true; await alerts.owners(client, `⚠️ ${label} du VPS est presque plein : ${v} %. Pense à faire de la place (vieux logs, sauvegardes) ou à prendre un VPS plus grand.`); }
    if (v < OK) warned[k] = false;
  }
}

const eur = n => `${Number(n || 0).toFixed(2).replace('.', ',')} €`;

function weekly() {
  const now = Date.now(), week = 7 * 86400000;
  const sold = data.orders.filter(o => o.status === 'accepted' && (o.acceptedAt || o.createdAt || 0) > now - week);
  const money = sold.reduce((a, o) => a + Number(o.total || 0), 0);
  const fresh = data.subs.filter(s => (s.createdAt || 0) > now - week).length;
  const live = data.subs.filter(s => !s.expired && s.expiresAt > now);
  const soon = live.filter(s => s.expiresAt - now < week).length;
  const u = usage();
  return [
    '## 📊 Ta semaine Glow Bots',
    `**Ventes :** ${sold.length} commande${sold.length > 1 ? 's' : ''}, ${eur(money)}`,
    `**Nouveaux bots :** ${fresh}`,
    `**Bots actifs :** ${live.length}, dont ${soon} qui finissent dans les 7 jours`,
    `**VPS :** disque ${u.disk ?? '?'} %, mémoire ${u.mem} %`
  ].join('\n');
}

// Lundi, 9 h à Paris, une seule fois par semaine.
async function maybeWeekly(client) {
  const p = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  if (p.getDay() !== 1 || p.getHours() < 9) return;
  const key = p.toISOString().slice(0, 10);
  if (data.weeklySent === key) return;
  data.weeklySent = key;
  save();
  await alerts.owners(client, weekly());
}

function start(client) {
  const tick = () => { check(client).catch(() => {}); maybeWeekly(client).catch(() => {}); };
  setTimeout(tick, 60 * 1000).unref?.();
  setInterval(tick, 10 * 60 * 1000).unref?.();
}

module.exports = { start, usage, weekly };
