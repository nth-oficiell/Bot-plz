// Lit et écrit des GIF animés, sans module en plus.
const MAX_WORK = 400e6; // pixels à parcourir au total : au-delà, le GIF est trop lourd pour le serveur

// Parcourt le fichier : taille, palette et une entrée par image. Les pixels ne sont pas encore décompressés.
function parse(buf) {
  if (buf.length < 13 || buf.toString('latin1', 0, 4) !== 'GIF8') throw new Error('pas un GIF');
  const width = buf.readUInt16LE(6), height = buf.readUInt16LE(8), frames = [];
  if (!width || !height || width * height > 8e6) throw new Error('image trop grande');
  let o = 13, global = null, control = {};
  if (buf[10] & 0x80) { const n = 3 << ((buf[10] & 7) + 1); global = buf.subarray(o, o + n); o += n; }
  const blocks = () => { const list = []; while (o < buf.length && buf[o]) { list.push(buf.subarray(o + 1, o + 1 + buf[o])); o += buf[o] + 1; } o++; return list; };
  while (o < buf.length) {
    const kind = buf[o++];
    if (kind === 0x21) {
      const label = buf[o++], list = blocks();
      if (label === 0xf9 && list[0]?.length >= 4) {
        const [flags, lo, hi, clear] = list[0];
        control = { dispose: (flags >> 2) & 7, delay: (lo | hi << 8) * 10, clear: flags & 1 ? clear : -1 };
      }
    } else if (kind === 0x2c) {
      if (o + 9 >= buf.length) break;
      const [x, y, w, h] = [0, 2, 4, 6].map(k => buf.readUInt16LE(o + k)), flags = buf[o + 8];
      o += 9;
      let colors = global;
      if (flags & 0x80) { const n = 3 << ((flags & 7) + 1); colors = buf.subarray(o, o + n); o += n; }
      const size = buf[o++], data = blocks();
      if (colors && w && h && size >= 2 && size <= 8) frames.push({ x, y, w, h, colors, size, data, laced: !!(flags & 0x40), dispose: 0, delay: 0, clear: -1, ...control });
      control = {};
    } else break;
  }
  if (!frames.length) throw new Error('GIF vide');
  if (frames.reduce((n, f) => n + f.w * f.h, 0) > MAX_WORK) throw new Error('GIF trop lourd');
  // Un délai nul ou de 10 ms vaut 100 ms, comme dans les navigateurs.
  for (const f of frames) if (f.delay < 20) f.delay = 100;
  return { width, height, frames };
}

function unpack({ data, size, w, h }) {
  const src = Buffer.concat(data), out = new Uint8Array(w * h);
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  const clear = 1 << size, end = clear + 1;
  for (let k = 0; k < clear; k++) suffix[k] = k;
  let bits = size + 1, next = end + 1, old = -1, first = 0, acc = 0, have = 0, at = 0;
  for (let p = 0; at < out.length;) {
    while (have < bits && p < src.length) { acc |= src[p++] << have; have += 8; }
    if (have < bits) break;
    const code = acc & ((1 << bits) - 1);
    acc >>>= bits; have -= bits;
    if (code === clear) { bits = size + 1; next = end + 1; old = -1; continue; }
    if (code === end || code > next || (old < 0 && code > end)) break;
    let c = code, n = 0;
    if (code === next) { if (old < 0) break; stack[n++] = first; c = old; }
    while (c > end) { stack[n++] = suffix[c]; c = prefix[c]; }
    first = suffix[c]; stack[n++] = first;
    while (n && at < out.length) out[at++] = stack[--n];
    if (old >= 0 && next < 4096) { prefix[next] = old; suffix[next++] = first; if (next === 1 << bits && bits < 12) bits++; }
    old = code;
  }
  return out;
}

// Rejoue le GIF et appelle `keep(image, délai)` pour `max` images au plus, réparties sur toute la durée.
function play(buf, max, keep) {
  const { width, height, frames } = parse(buf);
  const total = frames.reduce((n, f) => n + f.delay, 0), n = Math.min(max, frames.length);
  const data = new Uint8ClampedArray(width * height * 4);
  let time = 0, done = 0;
  for (const f of frames) {
    const saved = f.dispose === 3 ? data.slice() : null;
    const px = unpack(f);
    const rows = f.laced ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([a, s]) => { const l = []; for (let y = a; y < f.h; y += s) l.push(y); return l; }) : null;
    for (let j = 0; j < f.h; j++) {
      const y = f.y + (rows ? rows[j] : j);
      if (y >= height) continue;
      for (let i = 0; i < f.w && f.x + i < width; i++) {
        const c = px[j * f.w + i];
        if (c === f.clear) continue;
        const k = (y * width + f.x + i) * 4;
        data[k] = f.colors[c * 3]; data[k + 1] = f.colors[c * 3 + 1]; data[k + 2] = f.colors[c * 3 + 2]; data[k + 3] = 255;
      }
    }
    time += f.delay;
    // L'image affichée au début de chaque part de temps.
    if (done < n && time > total * done / n) {
      let parts = 0;
      while (done < n && time > total * done / n) { done++; parts++; }
      keep({ width, height, data }, total / n * parts);
    }
    if (f.dispose === 2) for (let y = f.y; y < Math.min(height, f.y + f.h); y++) data.fill(0, (y * width + f.x) * 4, (y * width + Math.min(width, f.x + f.w)) * 4);
    else if (saved) data.set(saved);
  }
}

// 255 couleurs pour toute l'animation, en coupant le nuage de couleurs en deux là où il est le plus large.
function palette(frames) {
  const count = new Map();
  for (const f of frames) for (let k = 0; k < f.length; k += 3 * 7) {
    const c = (f[k] >> 2) << 12 | (f[k + 1] >> 2) << 6 | f[k + 2] >> 2;
    count.set(c, (count.get(c) || 0) + 1);
  }
  const all = [...count].map(([c, n]) => ({ v: [(c >> 12) * 255 / 63, (c >> 6 & 63) * 255 / 63, (c & 63) * 255 / 63], n }));
  const measure = list => {
    const r = [0, 1, 2].map(i => { let a = 255, b = 0; for (const c of list) { a = Math.min(a, c.v[i]); b = Math.max(b, c.v[i]); } return b - a; });
    const axis = r.indexOf(Math.max(...r));
    return { list, axis, score: r[axis] * Math.sqrt(list.reduce((n, c) => n + c.n, 0)) };
  };
  const boxes = [measure(all)];
  while (boxes.length < 255) {
    let k = 0;
    for (let i = 1; i < boxes.length; i++) if (boxes[i].score > boxes[k].score) k = i;
    const { list, axis, score } = boxes[k];
    if (!score) break;
    list.sort((a, b) => a.v[axis] - b.v[axis]);
    const half = list.reduce((n, c) => n + c.n, 0) / 2;
    let sum = 0, cut = 0;
    while (cut < list.length - 1 && sum < half) sum += list[cut++].n;
    boxes.splice(k, 1, measure(list.slice(0, cut)), measure(list.slice(cut)));
  }
  return boxes.map(({ list }) => { const n = list.reduce((a, c) => a + c.n, 0); return [0, 1, 2].map(i => Math.round(list.reduce((a, c) => a + c.v[i] * c.n, 0) / n)); });
}

function pack(px, out) {
  const SIZE = 8, clear = 256, end = 257;
  const keys = new Int32Array(1 << 14).fill(-1), codes = new Uint16Array(1 << 14);
  let bits = 9, next = 258, acc = 0, have = 0, block = [];
  const flush = () => { if (block.length) { out.push(Buffer.from([block.length, ...block])); block = []; } };
  const put = c => { acc |= c << have; have += bits; while (have >= 8) { block.push(acc & 255); acc >>>= 8; have -= 8; if (block.length === 255) flush(); } };
  out.push(Buffer.from([SIZE]));
  put(clear);
  let cur = px[0];
  for (let i = 1; i < px.length; i++) {
    const key = cur << 8 | px[i];
    let h = (Math.imul(key, 0x9e3779b1) >>> 18);
    while (keys[h] !== -1 && keys[h] !== key) h = (h + 1) & 0x3fff;
    if (keys[h] === key) { cur = codes[h]; continue; }
    put(cur);
    if (next < 4096) { keys[h] = key; codes[h] = next; if (next === 1 << bits) bits++; next++; }
    else { put(clear); keys.fill(-1); bits = 9; next = 258; }
    cur = px[i];
  }
  put(cur); put(end);
  if (have) block.push(acc & 255);
  flush();
  out.push(Buffer.from([0]));
}

// `frames` : des images RVB de même taille. `delays` en millisecondes.
function encode(frames, delays, w, h) {
  const colors = palette(frames), near = new Int16Array(1 << 18).fill(-1), CLEAR = 255;
  // Une trame fixe adoucit les dégradés sans faire scintiller les parties immobiles.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v - 7.5) * 0.55);
  const find = (r, g, b) => {
    const key = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2;
    if (near[key] >= 0) return near[key];
    let best = 0, score = Infinity;
    for (let i = 0; i < colors.length; i++) { const c = colors[i], d = 0.35 * (c[0] - r) ** 2 + 0.5 * (c[1] - g) ** 2 + 0.15 * (c[2] - b) ** 2; if (d < score) { score = d; best = i; } }
    return near[key] = best;
  };
  const head = Buffer.alloc(13);
  head.write('GIF89a', 0, 'latin1'); head.writeUInt16LE(w, 6); head.writeUInt16LE(h, 8); head[10] = 0xf7;
  const table = Buffer.alloc(768);
  colors.forEach((c, i) => { table[i * 3] = c[0]; table[i * 3 + 1] = c[1]; table[i * 3 + 2] = c[2]; });
  const out = [head, table, Buffer.from([0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0])];
  const lim = v => v < 0 ? 0 : v > 255 ? 255 : v;
  let before = null;
  frames.forEach((f, n) => {
    const px = new Uint8Array(w * h), now = new Uint8Array(w * h);
    for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) {
      const t = BAYER[(y & 3) * 4 + (x & 3)];
      now[k] = find(lim(f[k * 3] + t), lim(f[k * 3 + 1] + t), lim(f[k * 3 + 2] + t));
      px[k] = before && before[k] === now[k] ? CLEAR : now[k];
    }
    before = now;
    const d = Math.max(2, Math.round(delays[n] / 10));
    const box = Buffer.alloc(10);
    box[0] = 0x2c; box.writeUInt16LE(w, 5); box.writeUInt16LE(h, 7);
    out.push(Buffer.from([0x21, 0xf9, 4, 4 | (n ? 1 : 0), d & 255, d >> 8, CLEAR, 0]), box);
    pack(px, out);
  });
  out.push(Buffer.from([0x3b]));
  return Buffer.concat(out);
}

const isGif = b => b.length > 13 && b.toString('latin1', 0, 4) === 'GIF8';
module.exports = { parse, play, encode, isGif };
