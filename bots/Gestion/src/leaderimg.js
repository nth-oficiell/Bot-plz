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

const W = 900, HEAD = 150, ROW = 92, PAD = 40;

// rows : [{ name, value }], déjà triées. title/subtitle en haut. accent : couleur du titre.
async function genCard({ title, subtitle, rows, accent = '#8b7cff', bg = '' }) {
  if (!PImage || !ensureFont()) return null;
  const n = Math.min(rows.length, 10);
  const H = HEAD + Math.max(1, n) * ROW + PAD;
  const img = PImage.make(W, H);
  const ctx = img.getContext('2d');

  // Fond : image si fournie, sinon dégradé sombre.
  const bitmap = bg ? await loadBg(bg) : null;
  if (bitmap) {
    const s = Math.max(W / bitmap.width, H / bitmap.height);
    const dw = bitmap.width * s, dh = bitmap.height * s;
    ctx.drawImage(bitmap, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.fillStyle = 'rgba(14,15,26,0.72)';
    ctx.fillRect(0, 0, W, H);
  } else {
    for (let y = 0; y < H; y++) {
      const t = y / H;
      const r = Math.round(18 + t * 10), g = Math.round(19 + t * 12), b = Math.round(34 + t * 26);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, y, W, 1);
    }
  }

  // Titre.
  ctx.fillStyle = accent; ctx.font = '40pt Glow';
  ctx.fillText(title, PAD, 66);
  if (subtitle) { ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = '20pt Glow'; ctx.fillText(subtitle, PAD, 104); }

  const medals = ['#ffd45e', '#cfd8e3', '#e0a46b'];
  for (let i = 0; i < Math.max(1, n); i++) {
    const y = HEAD + i * ROW;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    roundRect(ctx, PAD, y, W - PAD * 2, ROW - 16, 20); ctx.fill();
    if (!rows.length) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '22pt Glow';
      ctx.fillText('Personne pour l’instant.', PAD + 30, y + 46);
      break;
    }
    const row = rows[i]; if (!row) break;
    // Rang.
    ctx.fillStyle = i < 3 ? medals[i] : 'rgba(255,255,255,0.4)';
    ctx.font = '30pt Glow';
    ctx.fillText(`#${i + 1}`, PAD + 24, y + 48);
    // Nom.
    ctx.fillStyle = '#ffffff'; ctx.font = '26pt Glow';
    let name = row.name || '—';
    while (PImage.measureText && ctx.measureText(name).width > W - 420 && name.length > 3) name = name.slice(0, -2);
    if (name !== (row.name || '—')) name += '…';
    ctx.fillText(name, PAD + 110, y + 48);
    // Valeur (à droite).
    ctx.fillStyle = accent; ctx.font = '26pt Glow';
    const vw = ctx.measureText(row.value).width;
    ctx.fillText(row.value, W - PAD - 24 - vw, y + 48);
  }

  const out = path.join('/tmp', `glow-lb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`);
  await PImage.encodePNGToStream(img, fs.createWriteStream(out));
  const buf = fs.readFileSync(out);
  fs.unlink(out, () => {});
  return buf;
}

module.exports = { genCard, available: () => !!PImage };
