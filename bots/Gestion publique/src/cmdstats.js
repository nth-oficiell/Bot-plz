// Compte les commandes utilisées par serveur et par jour (30 jours gardés) ; +graphique les dessine.
const store = require('./store');
const { AttachmentBuilder } = require('discord.js');
const { card, V2 } = require('./ui');

const KEY = 'cmdstats';
const dayOf = (t = Date.now()) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
let pending = null;
function count(guildId, name) {
  if (!guildId || !name) return;
  const d = store.get(guildId, KEY, { days: {} });
  const k = dayOf(); const day = (d.days[k] ??= {});
  day[name] = (day[name] || 0) + 1;
  const keys = Object.keys(d.days).sort();
  while (keys.length > 30) delete d.days[keys.shift()];
  if (!pending) { pending = setTimeout(() => { pending = null; store.save(); }, 30_000); pending.unref?.(); }
}

async function chart(guildId, n) {
  const days = store.peek(guildId, KEY)?.days || {};
  const list = Array.from({ length: n }, (_, k) => dayOf(Date.now() - (n - 1 - k) * 86400_000));
  const totals = list.map(k => Object.values(days[k] || {}).reduce((a, b) => a + b, 0));
  const top = {}; for (const k of list) for (const [c, v] of Object.entries(days[k] || {})) top[c] = (top[c] || 0) + v;
  const best = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const c = require('./toile').toile(900, 420);
  c.box(0, 0, 900, 420, '#1e1f22');
  c.text(`Commandes sur ${n} jours`, 30, 46, 28, '#ffffff');
  c.text(`${totals.reduce((a, b) => a + b, 0)} au total`, 30, 76, 20, '#b5bac1', { w: 500 });
  const max = Math.max(1, ...totals), x0 = 30, y0 = 370, cw = 560, ch = 260, bw = cw / n;
  for (let k = 0; k <= 4; k++) c.box(x0, Math.round(y0 - ch * k / 4), cw, 1, '#3f4147');
  totals.forEach((v, k) => {
    const h = Math.max(2, Math.round(ch * v / max)), mid = x0 + (k + 0.5) * bw;
    c.box(x0 + k * bw + bw * 0.15, y0 - h, bw * 0.7, h, '#5865F2', Math.min(5, h / 2));
    if (n > 14) return;
    c.text(`${list[k].slice(8)}/${list[k].slice(5, 7)}`, mid, y0 + 22, n > 10 ? 13 : 15, '#b5bac1', { w: 500, align: 'center' });
    if (v) c.text(String(v), mid, y0 - h - 6, 15, '#ffffff', { w: 500, align: 'center' });
  });
  c.text('Les plus utilisées', 630, 130, 22, '#ffffff');
  best.forEach(([name, v], k) => { c.text(`${k + 1}. ${name}`, 630, 170 + k * 40, 20, '#b5bac1', { w: 500, max: 180 }); c.text(String(v), 870, 170 + k * 40, 20, '#ffffff', { w: 500, align: 'right' }); });
  if (!best.length) c.text('Pas encore de données', 630, 170, 20, '#b5bac1', { w: 500 });
  return c.png();
}

async function graphique(i) {
  const n = Math.min(30, Math.max(3, i.options.getInteger('jours') || 7));
  if (!i.viaPrefix) await i.deferReply();
  const file = new AttachmentBuilder(await chart(i.guildId, n), { name: 'graphique.png' });
  const p = { components: [card(0x5865F2, ['## Graphique des commandes', { gallery: 'attachment://graphique.png' }])], files: [file], flags: V2 };
  return i.viaPrefix ? i.reply(p) : i.editReply(p);
}

// Pour le site et l'appli : le total de chaque jour et les commandes les plus utilisées.
function series(guildId, n) {
  const days = store.peek(guildId, KEY)?.days || {};
  const list = Array.from({ length: n }, (_, k) => dayOf(Date.now() - (n - 1 - k) * 86400_000));
  const top = {}; for (const k of list) for (const [c, v] of Object.entries(days[k] || {})) top[c] = (top[c] || 0) + v;
  return { days: list.map(k => ({ day: k, total: Object.values(days[k] || {}).reduce((a, b) => a + b, 0) })), top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count })) };
}

module.exports = { count, chart, graphique, series };
