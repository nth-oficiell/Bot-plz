// Génère les images de classement (top-voc / top-msgs / top-duos).
// Pur JS via pureimage : aucune dépendance native. Si pureimage n'est pas installé,
// genCard renvoie null et on retombe sur un simple embed.
const fs = require('fs');
const path = require('path');
const https = require('https');

let PImage = null;
let fontReady = false;
try { PImage = require('pureimage'); } catch { PImage = null; }

function ensureFont() {
  if (!PImage || fontReady) return fontReady;
  try {
    const f = PImage.registerFont(path.join(__dirname, 'assets', 'fonts', 'Lato-Regular.ttf'), 'Glow');
    f.loadSync();
    fontReady = true;
  } catch (e) { console.error('[leaderimg] police :', e.message); fontReady = false; }
  return fontReady;
}

// Télécharge une image de fond (PNG/JPG) et la décode en bitmap pureimage. null si échec.
function loadBg(url) {
  return new Promise(resolve => {
    if (!PImage || !/^https:\/\//.test(url || '')) return resolve(null);
    const req = https.get(url, res => {
      if (res.statusCode !== 200) { res.resume(); return resolve(null); }
      const dec = /\.jpe?g(\?|$)/i.test(url) ? PImage.decodeJPEGFromStream : PImage.decodePNGFromStream;
      dec(res).then(resolve).catch(() => resolve(null));
    });
    req.on('error', () => resolve(null));
    req.setTimeout(8000, () => { req.destroy(); resolve(null); });
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const W = 900, HEAD = 164, ROW = 96, PAD = 40;

function hexToRgb(h) { const m = h.replace('#', ''); return [parseInt(m.slice(0,2),16), parseInt(m.slice(2,4),16), parseInt(m.slice(4,6),16)]; }
function mix(a, b, t) { return `rgb(${Math.round(a[0]+(b[0]-a[0])*t)},${Math.round(a[1]+(b[1]-a[1])*t)},${Math.round(a[2]+(b[2]-a[2])*t)})`; }

// Un pastille ronde avec l'initiale, couleur dérivée du nom (sert d'avatar).
function avatar(ctx, cx, cy, r, name, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  const ch = (name || '?').trim().charAt(0).toUpperCase() || '?';
  ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.font = `${Math.round(r)}pt Glow`;
  const w = ctx.measureText(ch).width;
  ctx.fillText(ch, cx - w / 2, cy + r * 0.5);
}
const AV_COLORS = ['#6c5ce7','#00b894','#0984e3','#e17055','#e84393','#fdcb6e','#00cec9','#a29bfe','#fd79a8','#55efc4'];
const colorFor = s => AV_COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];

// rows : [{ name, value, amount? }], déjà triées. amount sert pour la barre (sinon rang).
async function genCard({ title, subtitle, rows, accent = '#8b7cff', bg = '' }) {
  if (!PImage || !ensureFont()) return null;
  const acc = hexToRgb(accent);
  const n = Math.min(rows.length, 10);
  const H = HEAD + Math.max(1, n) * ROW + PAD;
  const img = PImage.make(W, H);
  const ctx = img.getContext('2d');

  // Fond.
  const bitmap = bg ? await loadBg(bg) : null;
  if (bitmap) {
    const s = Math.max(W / bitmap.width, H / bitmap.height);
    const dw = bitmap.width * s, dh = bitmap.height * s;
    ctx.drawImage(bitmap, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.fillStyle = 'rgba(12,13,22,0.76)'; ctx.fillRect(0, 0, W, H);
  } else {
    const top = [20, 21, 38], bot = [12, 13, 24];
    for (let y = 0; y < H; y++) { ctx.fillStyle = mix(top, bot, y / H); ctx.fillRect(0, y, W, 1); }
    // Halo accent en haut à gauche.
    for (let r = 220; r > 0; r -= 4) { ctx.fillStyle = `rgba(${acc[0]},${acc[1]},${acc[2]},${0.05 * (1 - r / 220)})`; ctx.beginPath(); ctx.arc(120, 70, r, 0, Math.PI * 2); ctx.fill(); }
  }

  // Bandeau titre.
  ctx.fillStyle = accent; ctx.fillRect(PAD, 44, 8, 60);
  ctx.fillStyle = '#ffffff'; ctx.font = '42pt Glow'; ctx.fillText(title, PAD + 26, 82);
  if (subtitle) { ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '19pt Glow'; ctx.fillText(subtitle, PAD + 26, 120); }
  // Séparateur.
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(PAD, HEAD - 18, W - PAD * 2, 2);

  const medals = ['#ffd45e', '#cfd8e3', '#e0a46b'];
  const maxAmt = Math.max(1, ...rows.map(r => Number(r.amount) || 0));
  if (!rows.length) {
    const y = HEAD;
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; roundRect(ctx, PAD, y, W - PAD * 2, ROW - 16, 22); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '23pt Glow'; ctx.fillText('Personne pour l\u2019instant.', PAD + 34, y + 50);
  }
  for (let i = 0; i < n; i++) {
    const row = rows[i]; if (!row) break;
    const y = HEAD + i * ROW;
    const podium = i < 3;
    // Carte de ligne.
    ctx.fillStyle = podium ? `rgba(${acc[0]},${acc[1]},${acc[2]},0.10)` : 'rgba(255,255,255,0.05)';
    roundRect(ctx, PAD, y, W - PAD * 2, ROW - 16, 22); ctx.fill();
    if (podium) { ctx.strokeStyle = `rgba(${hexToRgb(medals[i]).join(',')},0.5)`; ctx.lineWidth = 2; roundRect(ctx, PAD, y, W - PAD * 2, ROW - 16, 22); ctx.stroke(); }
    const midY = y + (ROW - 16) / 2;
    // Rang.
    ctx.fillStyle = podium ? medals[i] : 'rgba(255,255,255,0.45)'; ctx.font = '26pt Glow';
    ctx.fillText(`${i + 1}`, PAD + 28, midY + 10);
    // Avatar.
    avatar(ctx, PAD + 96, midY, 26, row.name, colorFor(row.name));
    // Nom.
    ctx.fillStyle = '#ffffff'; ctx.font = '25pt Glow';
    let name = row.name || '\u2014';
    const nameX = PAD + 138, nameMax = W - 300 - nameX;
    while (ctx.measureText(name).width > nameMax && name.length > 3) name = name.slice(0, -2);
    if (name !== (row.name || '\u2014')) name += '\u2026';
    ctx.fillText(name, nameX, midY - 2);
    // Barre de progression sous le nom.
    const barW = nameMax, barX = nameX, barY = midY + 14;
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; roundRect(ctx, barX, barY, barW, 8, 4); ctx.fill();
    const frac = Math.max(0.04, (Number(row.amount) || 0) / maxAmt);
    ctx.fillStyle = podium ? medals[i] : accent; roundRect(ctx, barX, barY, barW * frac, 8, 4); ctx.fill();
    // Valeur à droite.
    ctx.fillStyle = accent; ctx.font = '25pt Glow';
    const vw = ctx.measureText(row.value).width;
    ctx.fillText(row.value, W - PAD - 28 - vw, midY + 8);
  }

  const out = path.join('/tmp', `glow-lb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`);
  await PImage.encodePNGToStream(img, fs.createWriteStream(out));
  const buf = fs.readFileSync(out);
  fs.unlink(out, () => {});
  return buf;
}

module.exports = { genCard, available: () => !!PImage };
