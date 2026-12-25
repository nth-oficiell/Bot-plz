// Pour Mélanie : alerte quand le VPS est presque plein, et résumé de la semaine en MP chaque lundi matin.
const fs = require('fs');
const { data, save } = require('./db');
const alerts = require('./alerts');
const memory = require('./memory');

const FULL = 90; // % : on prévient
const CLEAN = 80; // % de mémoire : on fait le ménage
const OK = 85;   // % : on peut prévenir de nouveau la prochaine fois
const warned = { disk: false, mem: false };

function usage() {
  let disk = null;
  try { const s = fs.statfsSync(__dirname); disk = Math.round(100 * (1 - s.bavail / s.blocks)); } catch {}
  const mem = memory.state().percent; // null si l'hébergeur ne dit pas à combien on a droit
  return { disk, mem };
}

async function check(client) {
  let u = usage();
  // Mémoire haute : un ménage d'abord, et un message seulement si ça ne suffit pas.
  if (u.mem !== null && u.mem >= CLEAN) {
    const freed = memory.clean();
    console.log(`[vps] mémoire à ${u.mem} %, ménage : ${memory.mo(freed)} libérés`);
    u = { ...u, mem: memory.state().percent };
  }
  const say = {
    disk: v => `⚠️ Le disque du VPS est presque plein : ${v} %. Pense à faire de la place (vieux logs, sauvegardes) ou à prendre un VPS plus grand.`,
    mem: v => `⚠️ La mémoire vive du VPS est presque pleine : ${v} %, même après un ménage automatique.\n\n**Ce qui en prend le plus**\n${memory.report(5) || '- Je n’ai pas le droit de le voir sur ce serveur.'}\n\nEffacer des fichiers n’y changera rien. Ce qui aide : arrêter un programme de cette liste, redémarrer le manager, ou prendre un VPS avec plus de mémoire.`
  };
  for (const k of ['disk', 'mem']) {
    const v = u[k];
    if (v === null) continue;
    // Dans un conteneur, le disque est celui de la machine, partagé avec d'autres : on attend qu'il soit vraiment plein.
    if (v >= (k === 'disk' && memory.boxed() ? 97 : FULL) && !warned[k]) { warned[k] = true; await alerts.owners(client, say[k](v)); }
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
    `**VPS :** disque ${u.disk ?? '?'} %, mémoire ${u.mem === null ? memory.mo(memory.state().used) : `${u.mem} %`}`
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
