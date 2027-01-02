// Les images : la question (le mot en très gros) et le classement. Le fond est l'image du serveur ou sa bannière,
// floutée et assombrie, sinon un fond sombre propre à chaque jeu.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const P = require('pureimage');
const { toile, hasNoto, measure } = require('./toile');
const { once, picture } = require('./photos');
const botconfig = require('./botconfig');

const W = 1000, H = 560, DARK = '#101016', MAX_BYTES = 8 * 1024 * 1024, MAX_PIXELS = 12e6;
const C = { text: '#f4f4f6', soft: '#c9c9d2', muted: '#9a9aa6', card: '#1b1b23', gold: '#d9ae62', silver: '#c3c7d0', bronze: '#c08a5c' };

// ---------- L'image envoyée par le serveur ----------
// Elle passe toujours par Discord : le bot n'ouvre jamais un lien inconnu lui-même.
const HOSTS = /^(?:cdn\.discordapp\.com|media\.discordapp\.net|images-ext-\d\.discordapp\.net)$/;
function allowed(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  return u.protocol === 'https:' && HOSTS.test(u.host) ? u.href : null;
}
const imageFile = gid => path.join(botconfig.dataDir(), 'fonds', `${gid}.img`);
async function decode(b) {
  const png = b[0] === 0x89 && b[1] === 0x50, jpg = b[0] === 0xff && b[1] === 0xd8;
  if ((!png && !jpg) || (png && b.length > 24 && b.readUInt32BE(16) * b.readUInt32BE(20) > MAX_PIXELS)) throw new Error('format');
  const img = await (png ? P.decodePNGFromStream(Readable.from([b])) : P.decodeJPEGFromStream(Readable.from([b])));
  if (img.width * img.height > MAX_PIXELS) throw new Error('taille');
  return img;
}
// L'image est gardée dans data/ : un lien Discord expire au bout d'un jour. Renvoie une phrase si ça n'a pas marché.
async function keep(gid, url) {
  backs.clear(); blurred.delete(gid);
  try { fs.rmSync(imageFile(gid), { force: true }); } catch {}
  if (!url) return null;
  const safe = allowed(url);
  if (!safe) return 'L’image de fond doit venir de Discord : envoie-la dans un salon, puis copie son lien.';
  try {
    const r = await fetch(safe, { signal: AbortSignal.timeout(12000) });
    if (!r.ok || Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error(`réponse ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('trop lourde');
    await decode(buf);
    fs.mkdirSync(path.dirname(imageFile(gid)), { recursive: true });
    fs.writeFileSync(imageFile(gid), buf);
    return null;
  } catch { return 'Je n’arrive pas à lire l’image de fond (PNG ou JPG, 8 Mo au plus).'; }
}

// ---------- Le flou ----------
const BW = 250, BH = 140, R = 4;
// Réduit l'image (recadrée au format de la carte), puis la floute en trois passes dans les deux sens.
function blur(img) {
  const { width: iw, height: ih, data } = img, k = Math.max(BW / iw, BH / ih), ox = (iw - BW / k) / 2, oy = (ih - BH / k) / 2, n = Math.max(1, Math.min(4, Math.round(1 / k)));
  let a = new Uint8ClampedArray(BW * BH * 4), b = new Uint8ClampedArray(BW * BH * 4).fill(255);
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
    let r = 0, g = 0, bl = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = Math.min(iw - 1, Math.max(0, Math.floor(ox + (x + (i + 0.5) / n) / k))), v = Math.min(ih - 1, Math.max(0, Math.floor(oy + (y + (j + 0.5) / n) / k))), p = (v * iw + u) * 4;
      r += data[p]; g += data[p + 1]; bl += data[p + 2];
    }
    const p = (y * BW + x) * 4;
    a[p] = r / (n * n); a[p + 1] = g / (n * n); a[p + 2] = bl / (n * n); a[p + 3] = 255;
  }
  const pass = (from, to, step, len, lines, next) => {
    for (let l = 0; l < lines; l++) for (let c = 0; c < 3; c++) {
      const start = l * next + c, at = i => from[start + Math.min(len - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -R; i <= R; i++) sum += at(i);
      for (let i = 0; i < len; i++) { to[start + i * step] = sum / (2 * R + 1); sum += at(i + R + 1) - at(i - R); }
    }
  };
  for (let t = 0; t < 3; t++) { pass(a, b, 4, BW, BH, BW * 4); pass(b, a, BW * 4, BH, BW, 4); }
  return { width: BW, height: BH, data: a };
}
const blurred = new Map(); // serveur -> { tag, img }
async function source(guild) {
  const file = imageFile(guild.id);
  let tag = null, url = null;
  try { tag = `f${fs.statSync(file).mtimeMs}`; } catch { url = guild.bannerURL?.({ extension: 'png', size: 512, forceStatic: true }) || null; tag = url; }
  if (!tag) return null;
  const hit = blurred.get(guild.id);
  if (hit?.tag === tag) return hit;
  return once(`fond ${guild.id}`, async () => {
    const img = url ? await picture(url, 8000) : await decode(await fs.promises.readFile(file)).catch(() => null);
    if (!img) return null;
    if (blurred.size >= 20) blurred.delete(blurred.keys().next().value);
    const out = { tag, img: blur(img) };
    blurred.set(guild.id, out);
    return out;
  });
}

// ---------- Les fonds dessinés ----------
// Une couleur et deux halos par jeu.
const look = (color, a, b) => ({ color, halos: [[140, 40, 620, a, 0.75], [900, 560, 640, b, 0.7]] });
const LOOKS = {
  lettres: look('#131226', [96, 78, 190], [30, 120, 150]),
  phrase: look('#0f1a1c', [28, 128, 120], [60, 70, 150]),
  envers: look('#1c1017', [150, 60, 110], [90, 50, 140]),
  trous: look('#1a1510', [160, 112, 46], [120, 52, 70]),
  classement: look('#121420', [76, 88, 170], [150, 110, 50]),
};
// De grands ronds discrets dans les coins.
function decor(c, W_, H_) {
  for (const [x, y, r] of [[W_ - 60, 30, 130], [70, H_ - 20, 170], [W_ - 250, H_ + 40, 110]]) {
    for (let k = 0; k < 3; k++) {
      const ring = r - k * 26, points = Array.from({ length: 49 }, (_, i) => [x + ring * Math.cos((i * Math.PI) / 24), y + ring * Math.sin((i * Math.PI) / 24)]);
      c.line(points, ['#2a2940', '#262538', '#232231'][k], 2);
    }
  }
}
const backs = new Map(); // « serveur jeu hauteur » -> { tag, data } : un fond ne se dessine qu'une fois
async function back(c, guild, jeu, height) {
  const own = await source(guild).catch(() => null), key = `${guild.id} ${jeu} ${height}`, tag = own?.tag || 'dessin', kept = backs.get(key);
  if (kept?.tag === tag) return c.d.set(kept.data);
  const l = LOOKS[jeu] || LOOKS.lettres;
  if (own) await c.backdrop(DARK, [], own.img, 0.5);
  else { await c.backdrop(l.color, l.halos); decor(c, W, height); }
  if (backs.size >= 8) backs.delete(backs.keys().next().value);
  backs.set(key, { tag, data: c.d.slice() });
}

// Les caractères que la police ne connaît pas sont retirés.
const clean = s => [...String(s || '').normalize('NFKC')].filter(ch => hasNoto(ch)).join('').replace(/\s+/g, ' ').trim();
const bold = (c, s, x, y, size, color = C.text, opts = {}) => c.text(s, x, y, size, color, { w: 'n7', ...opts });
const soft = (c, s, x, y, size, color = C.soft, opts = {}) => c.text(s, x, y, size, color, { w: 'n5', ...opts });

// Découpe en lignes qui tiennent dans `max`.
function wrap(s, size, max, gap = 0) {
  const lines = [''];
  for (const word of s.split(' ')) {
    const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
    if (measure(next, size, 'n7', gap) <= max || !lines[lines.length - 1]) lines[lines.length - 1] = next; else lines.push(word);
  }
  return lines;
}
// La plus grande taille qui tient en `rows` lignes.
function fit(s, rows, max, gap) {
  for (let size = rows === 1 ? 150 : 66; ; size -= 4) {
    const lines = wrap(s, size, max, gap);
    if (size <= 24 || (lines.length <= rows && lines.every(l => measure(l, size, 'n7', gap) <= max))) return { size, lines: lines.slice(0, rows + 1) };
  }
}
function pill(c, x, y, s, align) {
  const w = measure(s, 28, 'n7') + 44, left = align === 'right' ? x - w : x;
  c.box(left, y, w, 52, '#000000', 26, 0.5);
  bold(c, s, left + w / 2, y + 36, 28, C.text, { align: 'center' });
}
// { guild, jeu, mot, consigne, level, points, nom }
async function question({ guild, jeu, mot, consigne, level, points, nom }) {
  const c = toile(W, H), phrase = jeu === 'phrase';
  await back(c, guild, jeu, H);
  c.box(40, 128, W - 80, 300, '#000000', 28, 0.42);
  bold(c, clean(consigne), W / 2, 92, 34, C.soft, { align: 'center', max: W - 80 });
  // Le mot à trous et les lettres sont espacés : on les lit une à une sur un téléphone.
  const text = clean(mot), gap = phrase || jeu === 'trous' ? 0 : 8, { size, lines } = fit(text, phrase ? 3 : 1, W - 140, gap);
  const step = size * 1.3, top = 278 - (step * (lines.length - 1)) / 2;
  lines.forEach((l, n) => bold(c, l, W / 2, top + n * step + size * 0.35, size, C.text, { align: 'center', gap }));
  pill(c, 40, H - 112, level, 'left');
  pill(c, W - 40, H - 112, `+${points} ${points > 1 ? 'pts' : 'pt'}`, 'right');
  soft(c, clean(nom), W / 2, H - 22, 26, C.muted, { align: 'center', max: W - 80 });
  return c.png();
}

// ---------- Le classement ----------
const ROW = 70, TOP = 150;
// rows : [{ rank, name, points, avatar }]
async function ranking({ guild, title, sub, rows, nom }) {
  const h = TOP + Math.max(rows.length, 3) * ROW + 62, c = toile(W, h);
  await back(c, guild, 'classement', h);
  bold(c, clean(title), W / 2, 72, 46, C.text, { align: 'center', max: W - 80 });
  soft(c, clean(sub), W / 2, 118, 28, C.soft, { align: 'center', max: W - 80 });
  if (!rows.length) soft(c, 'Aucun point pour l’instant', W / 2, TOP + 110, 34, C.muted, { align: 'center' });
  const avatars = await Promise.all(rows.map(r => picture(r.avatar, 4000, C.card)));
  rows.forEach((r, k) => {
    const y = TOP + k * ROW, medal = [C.gold, C.silver, C.bronze][r.rank - 1];
    c.box(40, y, W - 80, ROW - 8, '#000000', 18, medal ? 0.55 : 0.36);
    if (medal) c.box(56, y + 8, 60, ROW - 24, medal, 14);
    bold(c, String(r.rank), 86, y + 43, 30, medal ? '#16161c' : C.muted, { align: 'center', max: 58 });
    c.disc(160, y + 31, 25, '#3a3a46', avatars[k]);
    const name = clean(r.name) || 'Membre';
    if (!avatars[k]) bold(c, [...name][0].toUpperCase(), 160, y + 41, 28, C.soft, { align: 'center' });
    const w = bold(c, r.points, W - 64, y + 43, 32, medal || C.text, { align: 'right' });
    bold(c, name, 204, y + 43, 32, C.text, { max: W - 64 - w - 204 - 24 });
  });
  soft(c, clean(nom), W / 2, h - 22, 26, C.muted, { align: 'center', max: W - 80 });
  return c.png();
}

module.exports = { question, ranking, keep, allowed, blur };
