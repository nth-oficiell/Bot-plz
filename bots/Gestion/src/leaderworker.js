// Dessine une image de classement dans un fil à part, pour ne jamais figer le bot.
// Les formes sont calculées ici (bords lisses) ; pureimage ne sert qu'à lire la police et les photos.
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { Readable } = require('stream');
const P = require('pureimage');
const gif = require('./gif');

const FONTS = Object.fromEntries([500, 600].map(w => {
  const f = P.registerFont(path.join(__dirname, 'assets', 'fonts', `fredoka-${w}.ttf`), `F${w}`);
  f.loadSync();
  return [`F${w}`, f.font];
}));

const W = 1600, H = 902;
const MEDALS = [[255, 205, 84], [206, 216, 232], [232, 158, 104]];
const WHITE = [255, 255, 255];
const FALLBACK = [[124, 108, 240], [0, 168, 132], [30, 136, 229], [226, 108, 84], [219, 70, 140], [0, 158, 170]];
const pictures = new Map();

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const isPng = b => b.length > 24 && b[0] === 0x89 && b[1] === 0x50;

async function decode(buf) {
  if (isPng(buf) && buf.readUInt32BE(16) * buf.readUInt32BE(20) > 20e6) throw new Error('image trop grande');
  const s = Readable.from([buf]);
  return isPng(buf) ? P.decodePNGFromStream(s) : P.decodeJPEGFromStream(s, { maxResolutionInMP: 20, maxMemoryUsageInMB: 256 });
}

async function picture(url) {
  if (!url) return null;
  if (pictures.has(url)) return pictures.get(url);
  let img = null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (r.ok) img = await decode(Buffer.from(await r.arrayBuffer()));
  } catch {}
  if (pictures.size > 200) pictures.clear();
  // Une photo ratée n'est pas gardée : on réessaie à l'image suivante.
  if (img) pictures.set(url, img);
  return img;
}

// Moyenne des pixels couverts : une photo réduite reste nette.
function sample(img, u, v, step) {
  const n = Math.max(1, Math.min(4, Math.round(step)));
  let r = 0, g = 0, b = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = clamp(Math.floor(u + (i + 0.5) * step / n), 0, img.width - 1);
    const y = clamp(Math.floor(v + (j + 0.5) * step / n), 0, img.height - 1);
    const k = (y * img.width + x) * 4;
    r += img.data[k]; g += img.data[k + 1]; b += img.data[k + 2];
  }
  const t = n * n;
  return [r / t, g / t, b / t];
}

function canvas(h) {
  // `see` : ce qui reste visible du fond à travers le dessin. Le dessin se fait donc une seule fois, même si le fond bouge.
  const d = new Float32Array(W * h * 4), see = new Float32Array(W * h).fill(1);
  const put = (x, y, c, a) => {
    if (a <= 0 || x < 0 || y < 0 || x >= W || y >= h) return;
    const k = (y * W + x) * 4;
    for (let i = 0; i < 3; i++) d[k + i] = d[k + i] + (c[i] - d[k + i]) * a;
    see[y * W + x] *= 1 - a;
  };
  // Distance au bord d'un rectangle arrondi : négative à l'intérieur.
  const dist = (px, py, x, y, w, hh, r) => {
    const qx = Math.abs(px - x - w / 2) - w / 2 + r, qy = Math.abs(py - y - hh / 2) - hh / 2 + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const box = (x, y, w, hh, r, c, a, { border, borderA = 0, thick = 2, glow = 0, glowA = 0, fade = 0 } = {}) => {
    const m = Math.ceil(glow) + 1;
    for (let j = Math.floor(y - m); j < y + hh + m; j++) for (let i = Math.floor(x - m); i < x + w + m; i++) {
      const s = dist(i + 0.5, j + 0.5, x, y, w, hh, r);
      if (s > 0.5) { if (glow && s < glow) put(i, j, border || c, glowA * (1 - s / glow) ** 2); continue; }
      const cover = clamp(0.5 - s);
      put(i, j, c, a * cover * (1 - fade * clamp((j - y) / hh)));
      if (borderA) put(i, j, border, borderA * cover * clamp(s + thick + 0.5));
    }
  };
  const disc = (cx, cy, r, img, color, ring) => {
    if (ring) box(cx - r - 5, cy - r - 5, r * 2 + 10, r * 2 + 10, r + 5, ring, 1, { border: ring, glow: 22, glowA: 0.4 });
    const side = img ? Math.min(img.width, img.height) : 0, step = side / (r * 2);
    for (let j = Math.floor(cy - r); j <= cy + r; j++) for (let i = Math.floor(cx - r); i <= cx + r; i++) {
      const cover = clamp(r + 0.5 - Math.hypot(i + 0.5 - cx, j + 0.5 - cy));
      if (!cover) continue;
      const c = img ? sample(img, (img.width - side) / 2 + (i - cx + r) * step, (img.height - side) / 2 + (j - cy + r) * step, step) : color.map(v => v * (1.12 - 0.3 * clamp((j - cy + r) / (2 * r))));
      put(i, j, c.map(v => clamp(v, 0, 255)), cover);
    }
  };
  // Texte dessiné ici : pureimage troue les lettres dont les traits se croisent (1, t, +).
  const width = (t, size, font) => { let w = 0; FONTS[font].forEachGlyph(t, 0, 0, size * 4 / 3, undefined, (g, x, y, px) => { w = x + (g.advanceWidth || 0) * px / FONTS[font].unitsPerEm; }); return w; };
  const fill = (t, x0, y0, size, font, color) => {
    const edges = [];
    let sx = 0, sy = 0, px = 0, py = 0;
    const line = (x, y) => { if (y !== py) edges.push(y > py ? [px, py, x, y, 1] : [x, y, px, py, -1]); px = x; py = y; };
    for (const k of FONTS[font].getPath(t, x0, y0, size * 4 / 3).commands) {
      if (k.type === 'M') { line(sx, sy); sx = px = k.x; sy = py = k.y; }
      else if (k.type === 'L') line(k.x, k.y);
      else if (k.type === 'Z') line(sx, sy);
      else {
        const ax = px, ay = py;
        for (let i = 1; i <= 8; i++) {
          const u = i / 8, v = 1 - u;
          if (k.type === 'Q') line(v * v * ax + 2 * u * v * k.x1 + u * u * k.x, v * v * ay + 2 * u * v * k.y1 + u * u * k.y);
          else line(v ** 3 * ax + 3 * v * v * u * k.x1 + 3 * v * u * u * k.x2 + u ** 3 * k.x, v ** 3 * ay + 3 * v * v * u * k.y1 + 3 * v * u * u * k.y2 + u ** 3 * k.y);
        }
      }
    }
    if (!edges.length) return;
    const SUB = 5, cover = new Float32Array(W + 1);
    const y1 = Math.max(0, Math.floor(Math.min(...edges.map(e => e[1])))), y2 = Math.min(h, Math.ceil(Math.max(...edges.map(e => e[3]))));
    for (let y = y1; y < y2; y++) {
      cover.fill(0);
      for (let q = 0; q < SUB; q++) {
        const yy = y + (q + 0.5) / SUB;
        const hits = edges.filter(e => e[1] <= yy && e[3] > yy).map(e => [e[0] + (yy - e[1]) * (e[2] - e[0]) / (e[3] - e[1]), e[4]]).sort((a, b) => a[0] - b[0]);
        for (let i = 0, wind = 0; i < hits.length - 1; i++) {
          wind += hits[i][1];
          if (!wind) continue;
          const from = clamp(hits[i][0], 0, W), to = clamp(hits[i + 1][0], 0, W);
          for (let x = Math.floor(from); x < to; x++) cover[x] += (Math.min(x + 1, to) - Math.max(x, from)) / SUB;
        }
      }
      for (let x = 0; x < W; x++) if (cover[x]) put(x, y, color, Math.min(1, cover[x]));
    }
  };
  const text = (t, x, y, size, { font = 'F500', color = WHITE, align = 'left', max = 0 } = {}) => {
    let s = t;
    if (max && width(s, size, font) > max) { const cs = [...s]; while (cs.length > 1 && width(`${cs.join('').trimEnd()}…`, size, font) > max) cs.pop(); s = `${cs.join('').trimEnd()}…`; }
    const w = width(s, size, font);
    fill(s, align === 'center' ? x - w / 2 : align === 'right' ? x - w : x, y, size, font, color);
  };
  return { d, see, box, disc, text };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function png(d, w, h) {
  const chunk = (type, body) => {
    const b = Buffer.alloc(body.length + 12);
    b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8);
    let c = 0xffffffff;
    for (let i = 4; i < body.length + 8; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    b.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 8);
    return b;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0, o = 0; y < h; y++) { o++; for (let x = 0; x < w; x++) { const k = (y * w + x) * 4; raw[o++] = d[k]; raw[o++] = d[k + 1]; raw[o++] = d[k + 2]; } }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

const NIGHT = [17, 18, 30];
const first = file => { let img = null; gif.play(file, 1, f => { img ||= { ...f, data: f.data.slice() }; }); return img; };
// Le fond remplit l'image sans être déformé. `opacity` : de 0 (invisible) à 1 (l'image telle quelle).
function cover(img, w, h, opacity, put) {
  const scale = Math.min(img.width / w, img.height / h), ox = (img.width - w * scale) / 2, oy = (img.height - h * scale) / 2;
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) {
    const p = sample(img, ox + x * scale, oy + y * scale, scale);
    put(k, p.map((v, i) => v * opacity + NIGHT[i] * (1 - opacity)));
  }
}
function still(c, bg, opacity, accent) {
  const put = (k, p) => { for (let i = 0; i < 3; i++) c.d[k * 4 + i] += p[i] * c.see[k]; };
  if (bg) cover(bg, W, H, opacity, put);
  else for (let y = 0, k = 0; y < H; y++) for (let x = 0; x < W; x++, k++) {
    const halo = 0.42 * clamp(1 - Math.hypot((x - 320) / 1150, (y - 120) / 760)) ** 1.5;
    put(k, NIGHT.map((v, i) => v + (accent[i] - v) * halo));
  }
  return png(Uint8ClampedArray.from(c.d), W, H);
}
// Un GIF deux fois plus petit que l'image fixe : il repart sur Discord à chaque mise à jour.
const GIF_FRAMES = [20, 12, 7], GIF_MAX = 3.5e6;
const fits = new Map(); // fond -> nombre d'images qui a donné un fichier assez léger
function animate(c, file, opacity) {
  const w = W / 2, h = H / 2, top = new Float32Array(w * h * 3), see = new Float32Array(w * h);
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) for (const q of [0, 1, W, W + 1]) {
    const o = y * 2 * W + x * 2 + q;
    for (let i = 0; i < 3; i++) top[k * 3 + i] += c.d[o * 4 + i] / 4;
    see[k] += c.see[o] / 4;
  }
  const key = `${file.length}:${file.readUInt32LE(file.length >> 1 & ~3)}:${opacity}`;
  let out = null;
  for (let n = fits.get(key) || 0; n < GIF_FRAMES.length; n++) {
    const frames = [], delays = [];
    gif.play(file, GIF_FRAMES[n], (img, delay) => {
      const f = new Uint8ClampedArray(w * h * 3);
      cover(img, w, h, opacity, (k, p) => { for (let i = 0; i < 3; i++) f[k * 3 + i] = top[k * 3 + i] + p[i] * see[k]; });
      frames.push(f); delays.push(delay);
    });
    out = gif.encode(frames, delays, w, h);
    if (fits.size > 100) fits.clear();
    fits.set(key, n);
    if (out.length <= GIF_MAX) break;
  }
  return out;
}

// Disposition du modèle de Mélanie : le 1er à gauche, les 2e et 3e à droite, les 12 suivants dessous sur trois colonnes.
async function draw({ rows, accent, bgFile, opacity = 72, empty }) {
  const c = canvas(H);
  const file = bgFile ? fs.readFileSync(bgFile) : null;
  const moving = file && gif.isGif(file) && gif.parse(file).frames.length > 1;
  let bg = null;
  if (file && !moving) bg = gif.isGif(file) ? first(file) : await decode(file).catch(() => null);
  const pic = !!bg || moving;
  const panel = (x, y, w, h, color) => c.box(x, y, w, h, 22, pic ? [14, 15, 25] : WHITE, pic ? 0.58 : 0.06, { border: color, borderA: 0.9, thick: 3 });
  const soft = accent.map(v => Math.round(v + (255 - v) * 0.4)), grey = [186, 190, 210];
  const who = async (row, rank, x, cy, r, size, room) => {
    const list = row.people, duo = list.length > 1, rr = duo ? r * 0.74 : r, medal = MEDALS[rank - 1];
    for (let i = 0; i < list.length; i++) {
      const p = list[i], off = duo ? (i ? r - rr : rr - r) : 0, cx = x + r + off, y = cy + off, img = await picture(p.avatar);
      const color = FALLBACK[[...p.name].reduce((a, ch) => a + ch.codePointAt(0), 0) % FALLBACK.length];
      if (i) c.box(cx - rr - 3, y - rr - 3, rr * 2 + 6, rr * 2 + 6, rr + 3, [24, 25, 38], 1);
      c.disc(cx, y, rr, img, color, null);
      if (!img) c.text([...p.name][0].toUpperCase(), cx, y + rr * 0.36, Math.round(rr * 0.8), { font: 'F600', align: 'center' });
    }
    const b = medal ? 19 : 14, bx = x + r * 1.74, by = cy - r * 0.74;
    c.box(bx - b, by - b, b * 2, b * 2, b, medal || [44, 46, 66], 1, { border: medal || soft, borderA: medal ? 0 : 0.8, thick: 1.5 });
    c.text(String(rank), bx, by + b * 0.42, medal ? 19 : 12, { font: 'F600', color: medal ? [27, 28, 42] : WHITE, align: 'center' });
    const tx = x + r * 2 + r * 0.32;
    c.text(list[0].name, tx, cy - size * 0.05, size, { font: 'F600', max: room });
    if (duo) c.text(list[1].name, tx, cy + size * 1.35, size, { font: 'F600', max: room });
    else c.text(`@${list[0].tag}`, tx, cy + size * 1.1, Math.round(size * 0.62), { color: grey, max: room });
  };

  panel(75, 49, 485, 359, rows[0] ? MEDALS[0] : soft);
  panel(597, 49, 928, 160, rows[1] ? MEDALS[1] : soft);
  panel(597, 249, 928, 160, rows[2] ? MEDALS[2] : soft);
  panel(75, 433, 1450, 420, soft);
  if (!rows.length) c.text(empty, 800, 654, 32, { align: 'center' });
  if (rows[0]) {
    await who(rows[0], 1, 99, 152, 62, 30, 292);
    c.box(101, 246, 430, 3, 1.5, MEDALS[0], 0.8);
    c.text(rows[0].value, 104, 348, 50, { font: 'F600', color: MEDALS[0], max: 430 });
  }
  for (const i of [1, 2]) if (rows[i]) {
    const y = i === 1 ? 49 : 249;
    await who(rows[i], i + 1, 617, y + 80, 60, 29, 290);
    c.box(1080, y + 18, 3, 124, 1.5, MEDALS[i], 0.8);
    c.text(rows[i].value, 1120, y + 99, 46, { font: 'F600', color: MEDALS[i], max: 385 });
  }
  for (let k = 0; k < 12 && rows[k + 3]; k++) {
    const x = 97 + (k % 3) * 474, cy = 493 + Math.floor(k / 3) * 100, row = rows[k + 3];
    await who(row, k + 4, x, cy, 37, 20, 196);
    c.text(row.value, x + 452, cy + 10, 21, { font: 'F600', color: soft, align: 'right' });
  }
  return moving ? animate(c, file, opacity / 100) : still(c, bg, opacity / 100, accent);
}

let queue = Promise.resolve();
parentPort.on('message', ({ id, spec }) => {
  queue = queue.then(async () => {
    try { const image = await draw(spec); parentPort.postMessage({ id, image, moving: gif.isGif(image) }); }
    catch (e) { parentPort.postMessage({ id, error: e.message }); }
  });
});
