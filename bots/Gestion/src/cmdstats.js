// Compte les commandes utilisées par serveur et par jour (30 jours gardés) ; +graphique les dessine.
const path = require('path');
const { PassThrough } = require('stream');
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

let fonts = false;
function loadFonts(P) { if (fonts) return; for (const w of [500, 600]) P.registerFont(path.join(__dirname, 'assets', 'fonts', `fredoka-${w}.ttf`), `Gr${w}`).loadSync(); fonts = true; }

async function chart(guildId, n) {
  const P = require('pureimage'); loadFonts(P);
  const days = store.peek(guildId, KEY)?.days || {};
  const list = Array.from({ length: n }, (_, k) => dayOf(Date.now() - (n - 1 - k) * 86400_000));
  const totals = list.map(k => Object.values(days[k] || {}).reduce((a, b) => a + b, 0));
  const top = {}; for (const k of list) for (const [c, v] of Object.entries(days[k] || {})) top[c] = (top[c] || 0) + v;
  const best = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const W = 900, H = 420, img = P.make(W, H), c = img.getContext('2d');
  c.fillStyle = '#1e1f22'; c.fillRect(0, 0, W, H);
  c.fillStyle = '#ffffff'; c.font = '28px Gr600'; c.fillText(`Commandes sur ${n} jours`, 30, 46);
  c.fillStyle = '#b5bac1'; c.font = '20px Gr500'; c.fillText(`${totals.reduce((a, b) => a + b, 0)} au total`, 30, 76);
  const max = Math.max(1, ...totals), x0 = 30, y0 = 370, cw = 560, ch = 260, bw = cw / n;
  c.strokeStyle = '#3f4147'; c.lineWidth = 1; for (let k = 0; k <= 4; k++) { const y = y0 - ch * k / 4; c.beginPath(); c.moveTo(x0, y); c.lineTo(x0 + cw, y); c.stroke(); }
  totals.forEach((v, k) => {
    const h = Math.round(ch * v / max);
    c.fillStyle = '#5865F2'; c.fillRect(x0 + k * bw + bw * 0.15, y0 - h, bw * 0.7, Math.max(h, 2));
    if (n <= 14) { c.fillStyle = '#b5bac1'; c.font = '15px Gr500'; c.fillText(list[k].slice(8) + '/' + list[k].slice(5, 7), x0 + k * bw + bw * 0.12, y0 + 22); if (v) { c.fillStyle = '#ffffff'; c.fillText(String(v), x0 + k * bw + bw * 0.3, y0 - h - 6); } }
  });
  c.fillStyle = '#ffffff'; c.font = '22px Gr600'; c.fillText('Les plus utilisées', 630, 130);
  best.forEach(([name, v], k) => { c.fillStyle = '#b5bac1'; c.font = '20px Gr500'; c.fillText(`${k + 1}. ${name}`.slice(0, 18), 630, 170 + k * 40); c.fillStyle = '#ffffff'; c.fillText(String(v), 830, 170 + k * 40); });
  if (!best.length) { c.fillStyle = '#b5bac1'; c.font = '20px Gr500'; c.fillText('Pas encore de données', 630, 170); }
  const out = new PassThrough(), parts = []; out.on('data', d => parts.push(d));
  await P.encodePNGToStream(img, out);
  return Buffer.concat(parts);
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
