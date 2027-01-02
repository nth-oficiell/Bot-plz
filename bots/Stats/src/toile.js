// La toile des images : texte, cartes, photos et courbes dessinés ici, avec des bords lisses.
// pureimage troue les lettres dont les traits se croisent et ne lisse pas les bords : il ne sert qu'à lire les polices et les photos.
// Les coordonnées sont données sur une image de w x h, agrandie ensuite par `S` pour rester nette au zoom.
const path = require('path');
const zlib = require('zlib');
const { Readable } = require('stream');
const { promisify } = require('util');
const P = require('pureimage');

const S = 1.5;
const deflate = promisify(zlib.deflate);
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const rgb = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

// Fredoka (500, 600) pour les cartes du serveur, Noto Sans (n5, n7) pour la carte d'un membre, qui dessine aussi les emojis.
const FILES = { 500: 'fredoka-500', 600: 'fredoka-600', n5: 'noto-500', n7: 'noto-700', emoji: 'emoji' };
const fonts = {};
function font(w) {
  if (!fonts[w]) {
    const f = P.registerFont(path.join(__dirname, '..', 'assets', 'fonts', `${FILES[w]}.ttf`), `Sf${w}`);
    f.loadSync();
    fonts[w] = f.font;
  }
  return fonts[w];
}
const known = new Map();
// La police sait-elle dessiner ce caractère ? (sinon elle met un carré vide)
function has(ch, w = 600) {
  const key = `${w}${ch}`;
  if (!known.has(key)) known.set(key, ch === ' ' || font(w).charToGlyphIndex(ch) > 0);
  return known.get(key);
}
// pureimage ne lit que les codes sur 16 bits : dans emoji.ttf, les emojis à partir de U+1F000 sont rangés à partir de U+E000.
const inEmoji = ch => { const n = ch.codePointAt(0); return n >= 0x1f000 && n <= 0x1faff ? String.fromCharCode(n - 0x1f000 + 0xe000) : n >= 0xe000 && n <= 0xf8ff ? '' : ch; };
const hasNoto = ch => has(ch, 'n7') || (inEmoji(ch) !== '' && has(inEmoji(ch), 'emoji'));
// Un texte coupé en morceaux d'une seule police : [police, morceau, taille].
function runs(s, w, size) {
  if (w !== 'n5' && w !== 'n7') return [[w, s, size]];
  const out = [];
  for (const ch of s) {
    const f = has(ch, 'n7') ? w : 'emoji', c = f === 'emoji' ? inEmoji(ch) : ch, last = out[out.length - 1];
    if (last?.[0] === f) last[1] += c; else out.push([f, c, f === 'emoji' ? size * 0.86 : size]);
  }
  return out;
}

// ---------- Lettres ----------
// Chaque lettre est calculée une fois par taille, puis recopiée : { x, y, w, h, a: couverture de 0 à 255 }.
const glyphs = new Map();
const SUB = 4;
function mask(f, w, g, px, shift) {
  const key = `${w}|${g.index}|${px}|${shift}`;
  const hit = glyphs.get(key);
  if (hit !== undefined) return hit;
  const edges = [];
  let sx = 0, sy = 0, x0 = 0, y0 = 0, minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  const line = (x, y) => {
    if (y !== y0) edges.push(y > y0 ? [x0, y0, x, y, 1] : [x, y, x0, y0, -1]);
    minX = Math.min(minX, x0, x); maxX = Math.max(maxX, x0, x); minY = Math.min(minY, y0, y); maxY = Math.max(maxY, y0, y);
    x0 = x; y0 = y;
  };
  for (const k of g.getPath(shift / 4, 0, px).commands) {
    if (k.type === 'M') { sx = x0 = k.x; sy = y0 = k.y; }
    else if (k.type === 'L') line(k.x, k.y);
    else if (k.type === 'Z') line(sx, sy);
    else {
      const ax = x0, ay = y0;
      for (let i = 1; i <= 8; i++) {
        const u = i / 8, v = 1 - u;
        if (k.type === 'Q') line(v * v * ax + 2 * u * v * k.x1 + u * u * k.x, v * v * ay + 2 * u * v * k.y1 + u * u * k.y);
        else line(v ** 3 * ax + 3 * v * v * u * k.x1 + 3 * v * u * u * k.x2 + u ** 3 * k.x, v ** 3 * ay + 3 * v * v * u * k.y1 + 3 * v * u * u * k.y2 + u ** 3 * k.y);
      }
    }
  }
  let out = null;
  if (edges.length) {
    const X = Math.floor(minX), Y = Math.floor(minY), gw = Math.ceil(maxX) - X + 1, gh = Math.ceil(maxY) - Y + 1;
    const cover = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let q = 0; q < SUB; q++) {
      const yy = Y + y + (q + 0.5) / SUB;
      const hits = [];
      for (const e of edges) if (e[1] <= yy && e[3] > yy) hits.push([e[0] + (yy - e[1]) * (e[2] - e[0]) / (e[3] - e[1]) - X, e[4]]);
      hits.sort((a, b) => a[0] - b[0]);
      // Règle « non nul » : deux traits qui se croisent restent pleins.
      for (let i = 0, wind = 0; i < hits.length - 1; i++) {
        wind += hits[i][1];
        if (!wind) continue;
        const from = clamp(hits[i][0], 0, gw), to = clamp(hits[i + 1][0], 0, gw);
        for (let x = Math.floor(from); x < to; x++) cover[y * gw + x] += (Math.min(x + 1, to) - Math.max(x, from)) / SUB;
      }
    }
    out = { x: X, y: Y, w: gw, h: gh, a: Uint8Array.from(cover, v => Math.min(255, Math.round(v * 255))) };
  }
  if (glyphs.size > 6000) glyphs.clear();
  glyphs.set(key, out);
  return out;
}
function measure(s, size, w = 600, gap = 0) {
  let end = 0;
  for (const [name, part, px] of runs(s, w, size)) {
    const f = font(name), from = end;
    let n = 0;
    f.forEachGlyph(part, 0, 0, px, undefined, (g, x) => { end = from + x + gap * n++ + (g.advanceWidth || 0) * px / f.unitsPerEm; });
  }
  return end;
}

// Couleur d'une photo au point (u, v) : moyenne si elle est réduite, mélange des voisins si elle est agrandie.
function sampler(img) {
  const { width: iw, height: ih, data } = img, out = [0, 0, 0];
  const near = (x, y) => (clamp(y, 0, ih - 1) * iw + clamp(x, 0, iw - 1)) * 4;
  return (u, v, step) => {
    if (step <= 1.2) {
      const fx = u - 0.5, fy = v - 0.5, x = Math.floor(fx), y = Math.floor(fy), a = fx - x, b = fy - y;
      const p = near(x, y), q = near(x + 1, y), r = near(x, y + 1), s = near(x + 1, y + 1);
      for (let i = 0; i < 3; i++) out[i] = (data[p + i] * (1 - a) + data[q + i] * a) * (1 - b) + (data[r + i] * (1 - a) + data[s + i] * a) * b;
      return out;
    }
    const n = Math.min(4, Math.ceil(step));
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = near(Math.floor(u + ((i + 0.5) / n - 0.5) * step), Math.floor(v + ((j + 0.5) / n - 0.5) * step));
      r += data[k]; g += data[k + 1]; b += data[k + 2];
    }
    out[0] = r / (n * n); out[1] = g / (n * n); out[2] = b / (n * n);
    return out;
  };
}

// La couleur et les halos sont les mêmes pour tous les serveurs : calculés une seule fois, puis recopiés.
const glows = new Map();
function glow(color, halos, W, H) {
  const key = JSON.stringify([color, halos, W, H]), hit = glows.get(key);
  if (hit) return hit;
  const d = new Uint8ClampedArray(W * H * 3), base = rgb(color);
  for (let y = 0, n = 0; y < H; y++) for (let x = 0; x < W; x++, n += 3) {
    let r = base[0], g = base[1], b = base[2];
    for (const [hx, hy, hr, hc, force] of halos) {
      const q = 1 - Math.sqrt((x / S - hx) ** 2 + (y / S - hy) ** 2) / hr;
      if (q <= 0) continue;
      const a = force * q;
      r += (hc[0] - r) * a; g += (hc[1] - g) * a; b += (hc[2] - b) * a;
    }
    d[n] = r; d[n + 1] = g; d[n + 2] = b;
  }
  if (glows.size >= 12) glows.delete(glows.keys().next().value);
  glows.set(key, d);
  return d;
}

// Le texte coupé avec « … » s'il dépasse `max`.
function cut(s, size, weight, max, gap) {
  const str = String(s);
  if (!max || measure(str, size, weight, gap) <= max) return str;
  const cs = [...str];
  while (cs.length > 1 && measure(`${cs.join('').trimEnd()}…`, size, weight, gap) > max) cs.pop();
  return `${cs.join('').trimEnd()}…`;
}

// ---------- Le dessin lui-même ----------
function peindre(w, h) {
  const W = Math.round(w * S), H = Math.round(h * S), d = new Uint8ClampedArray(W * H * 3);
  const put = (x, y, r, g, b, a) => {
    if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
    const k = (y * W + x) * 3;
    if (a >= 1) { d[k] = r; d[k + 1] = g; d[k + 2] = b; return; }
    d[k] += (r - d[k]) * a; d[k + 1] += (g - d[k + 1]) * a; d[k + 2] += (b - d[k + 2]) * a;
  };

  // `force` : de 0 à 1, pour laisser voir le fond à travers.
  function box(x, y, bw, bh, color, r = 0, force = 1) {
    x *= S; y *= S; bw *= S; bh *= S; r = Math.max(0, Math.min(r * S, bw / 2, bh / 2));
    const [cr, cg, cb] = rgb(color);
    const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(W, Math.ceil(x + bw)), y0 = Math.max(0, Math.floor(y)), y1 = Math.min(H, Math.ceil(y + bh));
    for (let j = y0; j < y1; j++) {
      const cy = j + 0.5, ey = clamp(Math.min(cy - y, y + bh - cy) + 0.5), dy = Math.max(y + r - cy, cy - (y + bh - r), 0);
      // L'intérieur est plein : il est rempli d'un coup, seuls les bords sont calculés point par point.
      const side = Math.ceil(dy ? r : 0) + 1, from = ey >= 1 ? Math.min(x1, x0 + side) : x1, to = Math.max(from, x1 - side);
      for (let i = x0; i < x1; i++) {
        if (i === from) {
          const end = (j * W + to) * 3;
          let k = (j * W + from) * 3;
          if (force < 1) for (; k < end; k += 3) { d[k] += (cr - d[k]) * force; d[k + 1] += (cg - d[k + 1]) * force; d[k + 2] += (cb - d[k + 2]) * force; }
          else for (; k < end; k += 3) { d[k] = cr; d[k + 1] = cg; d[k + 2] = cb; }
          i = to; if (i >= x1) break;
        }
        const cx = i + 0.5, dx = Math.max(x + r - cx, cx - (x + bw - r), 0);
        put(i, j, cr, cg, cb, force * (dx && dy ? clamp(r - Math.sqrt(dx * dx + dy * dy) + 0.5) : Math.min(ey, clamp(Math.min(cx - x, x + bw - cx) + 0.5))));
      }
    }
  }
  function disc(cx, cy, r, color, img) {
    cx *= S; cy *= S; r *= S;
    const [cr, cg, cb] = color ? rgb(color) : [0, 0, 0];
    const side = img ? Math.min(img.width, img.height) : 0, step = side / (r * 2), at = img && sampler(img);
    for (let j = Math.floor(cy - r) - 1; j <= cy + r + 1; j++) for (let i = Math.floor(cx - r) - 1; i <= cx + r + 1; i++) {
      const a = clamp(r + 0.5 - Math.sqrt((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2));
      if (!a) continue;
      if (!img) { put(i, j, cr, cg, cb, a); continue; }
      const p = at((img.width - side) / 2 + (i + 0.5 - cx + r) * step, (img.height - side) / 2 + (j + 0.5 - cy + r) * step, step);
      put(i, j, p[0], p[1], p[2], a);
    }
  }
  // Forme pleine sans creux, points donnés dans le sens des aiguilles d'une montre.
  function poly(points, color) {
    const [cr, cg, cb] = rgb(color), p = points.map(([x, y]) => [x * S, y * S]), xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    const sides = p.map(([ax, ay], n) => { const [bx, by] = p[(n + 1) % p.length], len = Math.hypot(bx - ax, by - ay) || 1; return [ax, ay, (ay - by) / len, (bx - ax) / len]; });
    for (let j = Math.floor(Math.min(...ys)) - 1; j <= Math.max(...ys) + 1; j++) for (let i = Math.floor(Math.min(...xs)) - 1; i <= Math.max(...xs) + 1; i++) {
      let near = 1;
      for (const [ax, ay, nx, ny] of sides) near = Math.min(near, (i + 0.5 - ax) * nx + (j + 0.5 - ay) * ny + 0.5);
      put(i, j, cr, cg, cb, near);
    }
  }
  // Ligne brisée d'une épaisseur donnée.
  function line(points, color, thick) {
    const [cr, cg, cb] = rgb(color), t = (thick * S) / 2;
    for (let n = 1; n < points.length; n++) {
      const ax = points[n - 1][0] * S, ay = points[n - 1][1] * S, bx = points[n][0] * S, by = points[n][1] * S;
      const vx = bx - ax, vy = by - ay, len = vx * vx + vy * vy || 1;
      for (let j = Math.floor(Math.min(ay, by) - t - 1); j <= Math.max(ay, by) + t + 1; j++) for (let i = Math.floor(Math.min(ax, bx) - t - 1); i <= Math.max(ax, bx) + t + 1; i++) {
        const u = clamp(((i + 0.5 - ax) * vx + (j + 0.5 - ay) * vy) / len);
        put(i, j, cr, cg, cb, clamp(t + 0.5 - Math.sqrt((i + 0.5 - ax - u * vx) ** 2 + (j + 0.5 - ay - u * vy) ** 2)));
      }
    }
  }
  // Zone sous une courbe, jusqu'à la ligne `floor`, de plus en plus transparente vers le bas.
  function area(points, floor, color, from = 0.45, to = 0.05) {
    const [cr, cg, cb] = rgb(color), bottom = floor * S, high = Math.min(...points.map(p => p[1])) * S;
    for (let n = 1; n < points.length; n++) {
      const [ax, ay] = points[n - 1], [bx, by] = points[n];
      for (let i = Math.round(ax * S); i < Math.round(bx * S); i++) {
        const top = (ay + ((by - ay) * (i + 0.5 - ax * S)) / ((bx - ax) * S || 1)) * S;
        for (let j = Math.floor(top); j < bottom; j++) put(i, j, cr, cg, cb, (from + (to - from) * clamp((j - high) / (bottom - high || 1))) * clamp(j + 1 - top));
      }
    }
  }
  function text(s, x, y, size, color, { w: weight = 600, align = 'left', max, alpha = 1, gap = 0 } = {}) {
    const str = cut(s, size, weight, max, gap);
    const width = measure(str, size, weight, gap), base = Math.round(y * S), [cr, cg, cb] = rgb(color);
    let left = (align === 'right' ? x - width : align === 'center' ? x - width / 2 : x) * S;
    for (const [name, part, partSize] of runs(str, weight, size)) {
      const f = font(name), px = partSize * S, from = left;
      let n = 0;
      f.forEachGlyph(part, 0, 0, px, undefined, (g, at) => {
        const gx = from + at + gap * S * n++;
        left = gx + ((g.advanceWidth || 0) * px) / f.unitsPerEm;
        let ox = Math.floor(gx), shift = Math.round((gx - ox) * 4);
        if (shift === 4) { ox++; shift = 0; }
        const m = mask(f, name, g, px, shift);
        if (!m) return;
        for (let j = 0, k = 0; j < m.h; j++) for (let i = 0; i < m.w; i++, k++) if (m.a[k]) put(ox + m.x + i, base + m.y + j, cr, cg, cb, (m.a[k] / 255) * alpha);
      });
    }
    return width;
  }
  // Fond : une couleur, des halos doux [x, y, rayon, [r, g, b], force], puis une photo recadrée par-dessus.
  // Dessiné par petits morceaux : les autres bots répondent entre deux.
  async function backdrop(color, halos, img, opacity) {
    d.set(glow(color, halos, W, H));
    if (!img) return;
    const k = Math.max(W / img.width, H / img.height), step = 1 / k, ox = (img.width - W / k) / 2, oy = (img.height - H / k) / 2;
    const { width: iw, height: ih, data } = img, at = sampler(img), smooth = step <= 1.2;
    // Pour chaque colonne : les deux points voisins de la photo et leur part, calculés une seule fois.
    const xa = new Int32Array(W), xb = new Int32Array(W), xf = new Float64Array(W);
    for (let x = 0; x < W; x++) { const u = ox + (x + 0.5) / k - 0.5, i = Math.floor(u); xf[x] = u - i; xa[x] = clamp(i, 0, iw - 1) * 4; xb[x] = clamp(i + 1, 0, iw - 1) * 4; }
    let since = Date.now();
    for (let y = 0, n = 0; y < H; y++) {
      const v = oy + (y + 0.5) / k, j = Math.floor(v - 0.5), f = v - 0.5 - j, ra = clamp(j, 0, ih - 1) * iw * 4, rb = clamp(j + 1, 0, ih - 1) * iw * 4;
      for (let x = 0; x < W; x++, n += 3) {
        if (!smooth) {
          const p = at(ox + (x + 0.5) / k, v, step);
          d[n] += (p[0] - d[n]) * opacity; d[n + 1] += (p[1] - d[n + 1]) * opacity; d[n + 2] += (p[2] - d[n + 2]) * opacity;
          continue;
        }
        const a = xf[x], p = ra + xa[x], q = ra + xb[x], r = rb + xa[x], t = rb + xb[x];
        for (let c = 0; c < 3; c++) {
          const top = data[p + c] + (data[q + c] - data[p + c]) * a, low = data[r + c] + (data[t + c] - data[r + c]) * a;
          d[n + c] += (top + (low - top) * f - d[n + c]) * opacity;
        }
      }
      if (Date.now() - since > 8) { await new Promise(setImmediate); since = Date.now(); }
    }
  }
  // Assombrit des bandes posées en travers : [y, force], reliées en ligne droite.
  function voile(bandes) {
    for (let n = 1; n < bandes.length; n++) {
      const [a, from] = bandes[n - 1], [b, to] = bandes[n];
      if (!from && !to) continue;
      for (let y = Math.round(a * S); y < Math.round(b * S); y++) {
        const keep = 1 - (from + (to - from) * ((y / S - a) / (b - a)));
        for (let p = y * W * 3, end = p + W * 3; p < end; p++) d[p] *= keep;
      }
    }
  }
  // `cliche` : une copie de ce qui est déjà dessiné ; `pose` la remet sur une autre image.
  return { box, disc, poly, line, area, text, backdrop, voile, pose: data => d.set(data), cliche: async () => d.slice(), png: () => png(d, W, H) };
}

// ---------- Dessiner sans figer les bots ----------
// Tous les bots tournent dans le même processus : une image dessinée là les fait tous attendre. Ici chaque trait est seulement noté,
// puis l'image se fait dans un autre fil (utils/ouvriers.js). Sans lui, elle se dessine sur place, comme avant.
const TRAITS = ['box', 'poly', 'line', 'area', 'voile', 'pose'];
// Une photo est partagée avec l'autre fil au lieu d'être recopiée à chaque image.
function partage(img) {
  if (!img) return null;
  if (!(img.data.buffer instanceof SharedArrayBuffer)) { const d = new Uint8ClampedArray(new SharedArrayBuffer(img.data.length)); d.set(img.data); img.data = d; }
  return { width: img.width, height: img.height, data: img.data };
}
async function rejouer(w, h, traits, fin = 'png') {
  const c = peindre(w, h);
  for (const [nom, args] of traits) await c[nom](...args);
  return c[fin]();
}
function toile(w, h) {
  const ailleurs = globalThis.__glowOuvriers;
  if (!ailleurs) return peindre(w, h);
  let traits = [];
  const faire = fin => ailleurs.dessin(__filename, w, h, traits, fin).catch(() => rejouer(w, h, traits, fin));
  const c = {};
  for (const nom of TRAITS) c[nom] = (...args) => { traits.push([nom, args]); };
  c.disc = (x, y, r, color, img) => { traits.push(['disc', [x, y, r, color, partage(img)]]); };
  c.text = (s, x, y, size, color, o = {}) => {
    const str = cut(s, size, o.w || 600, o.max, o.gap || 0);
    traits.push(['text', [str, x, y, size, color, { ...o, max: 0 }]]);
    return measure(str, size, o.w || 600, o.gap || 0);
  };
  c.backdrop = async (color, halos, img, opacity) => { traits.push(['backdrop', [color, halos, partage(img), opacity]]); };
  c.cliche = async () => { const data = await faire('cliche'); traits = [['pose', [data]]]; return data; };
  c.png = () => faire('png');
  return c;
}

// Lit une photo (PNG ou JPG), elle aussi dans un autre fil. Les parties transparentes prennent la couleur `under`.
async function photo(buf, under) {
  if (globalThis.__glowOuvriers) return globalThis.__glowOuvriers.photo(__filename, buf, under);
  const flux = Readable.from([buf]), img = await (buf[0] === 0xff && buf[1] === 0xd8 ? P.decodeJPEGFromStream(flux) : P.decodePNGFromStream(flux)), d = img.data;
  if (under) {
    const [cr, cg, cb] = rgb(under);
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 255) { const a = d[k + 3] / 255; d[k] = cr + (d[k] - cr) * a; d[k + 1] = cg + (d[k + 1] - cg) * a; d[k + 2] = cb + (d[k + 2] - cb) * a; d[k + 3] = 255; }
  }
  return partage(img);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type, body) {
  const b = Buffer.alloc(body.length + 12);
  b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8);
  let c = 0xffffffff;
  for (let i = 4; i < body.length + 8; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  b.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 8);
  return b;
}
// La compression se fait hors du fil principal : le bot ne se fige pas.
async function png(d, W, H) {
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  const row = W * 3, raw = Buffer.alloc(H * (row + 1));
  raw.set(d.subarray(0, row), 1);
  for (let y = 1, k = row; y < H; y++) {
    let o = y * (row + 1);
    raw[o++] = 2; // chaque ligne notée par rapport à celle du dessus : fichier plus léger
    for (const end = k + row; k < end; k++) raw[o++] = d[k] - d[k - row];
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', await deflate(raw, { level: 4 })), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = { toile, rejouer, photo, has, hasNoto, measure };
