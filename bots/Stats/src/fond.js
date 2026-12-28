// Le fond des images, choisi pour chaque serveur avec S?fond : celui d'origine, la bannière du serveur, une couleur
// ou une image envoyée. Le choix est dans data/fonds.json et l'image dans data/fonds/<serveur>.img.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const P = require('pureimage');
const botconfig = require('./botconfig');
const { once, picture } = require('./photos');

const OPACITY = 70, MAX_BYTES = 8 * 1024 * 1024, MAX_PIXELS = 12e6, DARK = '#121212';
const COLORS = {
  noir: '#0b0b0d', gris: '#2b2d31', bleu: '#16324f', nuit: '#101a33', violet: '#2a1b4d', rose: '#4a1836', rouge: '#4a1518',
  bordeaux: '#33101c', orange: '#4d2a10', marron: '#2e2018', vert: '#14352a', turquoise: '#0f3b40', blanc: '#e9e9ec',
};

// ---------- Le choix de chaque serveur ----------
const file = () => path.join(botconfig.dataDir(), 'fonds.json');
const imageFile = gid => path.join(botconfig.dataDir(), 'fonds', `${gid}.img`);
let all = null;
function load() {
  if (!all) { try { all = JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { all = {}; } }
  return all;
}
const get = gid => ({ kind: 'origine', opacity: OPACITY, ...load()[gid] });
function set(gid, patch) {
  load()[gid] = { ...get(gid), ...patch, at: Date.now() };
  fs.writeFileSync(`${file()}.tmp`, JSON.stringify(all));
  fs.renameSync(`${file()}.tmp`, file());
}
// Change à chaque réglage : une image déjà dessinée avec l'ancien fond n'est pas renvoyée.
const version = gid => load()[gid]?.at || 0;
const hasImage = gid => fs.existsSync(imageFile(gid));

// « #1e1e2e », « 1e1e2e », « #fff », « bleu nuit »
function color(text) {
  const s = String(text || '').trim().toLowerCase(), hex = /^#?([\da-f]{6}|[\da-f]{3})$/.exec(s)?.[1];
  if (hex) return `#${hex.length === 3 ? [...hex].map(c => c + c).join('') : hex}`;
  return COLORS[s.replace(/^bleu nuit$/, 'nuit')] || null;
}

// ---------- L'image envoyée ----------
// Elle passe toujours par Discord, qui la donne en PNG et déjà réduite : le bot n'ouvre jamais un lien inconnu lui-même.
const HOSTS = /^(?:cdn\.discordapp\.com|media\.discordapp\.net|images-ext-\d\.discordapp\.net)$/;
function viaDiscord({ url, width, height }) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || !HOSTS.test(u.host)) return null;
  if (/^\/(?:ephemeral-)?attachments\//.test(u.pathname)) u.host = 'media.discordapp.net';
  if (u.host !== 'cdn.discordapp.com') {
    u.searchParams.set('format', 'png');
    if (width && height) {
      const k = Math.min(1, Math.max(1200 / width, 680 / height));
      u.searchParams.set('width', Math.round(width * k)); u.searchParams.set('height', Math.round(height * k));
    }
  }
  return u.href;
}
const sizeOf = b => (b[0] === 0x89 && b.length > 24 ? b.readUInt32BE(16) * b.readUInt32BE(20) : 0);
async function decode(b) {
  const png = b[0] === 0x89 && b[1] === 0x50, jpg = b[0] === 0xff && b[1] === 0xd8;
  if (!png && !jpg) throw new Error('format');
  if (sizeOf(b) > MAX_PIXELS) throw new Error('taille');
  const img = await (png ? P.decodePNGFromStream(Readable.from([b])) : P.decodeJPEGFromStream(Readable.from([b])));
  const d = img.data, base = parseInt(DARK.slice(1, 3), 16);
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 255) { const a = d[k + 3] / 255; for (let c = 0; c < 3; c++) d[k + c] = base + (d[k + c] - base) * a; d[k + 3] = 255; }
  return img;
}
// Garde l'image et la met en fond. Renvoie une phrase si ça n'a pas marché.
async function saveImage(gid, source) {
  const url = viaDiscord(source);
  if (!url) return 'Envoie plutôt l’image en pièce jointe : je n’ouvre que les images qui passent par Discord.';
  let buf;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!r.ok || Number(r.headers.get('content-length')) > MAX_BYTES) throw new Error(`réponse ${r.status}`);
    buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('trop lourde');
  } catch { return 'Je n’arrive pas à récupérer cette image (8 Mo maximum). Renvoie-la et réessaie.'; }
  try { await decode(buf); } catch { return 'Je n’arrive pas à lire cette image. Essaie en PNG ou en JPG, un peu plus petite.'; }
  fs.mkdirSync(path.dirname(imageFile(gid)), { recursive: true });
  fs.writeFileSync(imageFile(gid), buf);
  set(gid, { kind: 'image' });
  return null;
}
// L'image d'un message : pièce jointe d'abord, sinon l'aperçu que Discord fait d'un lien.
function imageOf(message) {
  const a = [...(message?.attachments?.values?.() || [])].find(x => /^image\//.test(x.contentType || '') || /\.(png|jpe?g|webp|gif)$/i.test(x.name || ''));
  if (a) return { url: a.proxyURL || a.url, width: a.width, height: a.height };
  const e = (message?.embeds || []).map(x => x.image || x.thumbnail).find(x => x?.proxyURL);
  return e ? { url: e.proxyURL, width: e.width, height: e.height } : null;
}

// ---------- La bannière du serveur ----------
const banners = new Map(); // serveur -> { url, at, img } : la bannière décodée, gardée 10 minutes
// Déjà vue : on la donne tout de suite, et elle est relue en arrière-plan pour la fois d'après.
async function bannerOf(guild) {
  const hit = banners.get(guild.id);
  if (hit && Date.now() - hit.at < 600000) return hit;
  const fresh = once(`g${guild.id}`, () => readBanner(guild, hit));
  if (!hit) return fresh;
  fresh.catch(() => {});
  return hit;
}
async function readBanner(guild, hit) {
  // La bannière du serveur (celle en haut de la liste des salons), relue sur Discord toutes les 10 minutes.
  const fresh = await guild.fetch().catch(() => guild);
  const url = fresh.bannerURL?.({ extension: 'png', size: 1024, forceStatic: true }) || null;
  const img = url ? (hit?.url === url && hit.img ? hit.img : await picture(url, 10000)) : null;
  const out = { url, at: Date.now(), img };
  banners.set(guild.id, out);
  return out;
}

// ---------- Le dessin ----------
// Un fond avec une image coûte cher à dessiner : il est gardé tout fait pour 12 serveurs (5 Mo chacun).
const BACKS = 12, NONE = [];
const SEEN = 0.86; // sur un fond choisi, les cadres laissent un peu voir l'image
// Assombrit le haut et le bas, là où des textes sont posés sans cadre : [y, force], relié en ligne droite.
const VEIL = [[0, 0.66], [112, 0.66], [168, 0], [625, 0], [648, 0.62], [680, 0.62]];
function veil(c, own) {
  const line = c.d.length / 3 / own.w / own.h, W = Math.round(own.w * Math.sqrt(line)), k = W / own.w; // l'image peut être dessinée plus grande que ses mesures
  for (let n = 1; n < VEIL.length; n++) {
    const [a, from] = VEIL[n - 1], [b, to] = VEIL[n];
    if (!from && !to) continue;
    for (let y = Math.round(a * k); y < Math.round(b * k); y++) {
      const keep = 1 - (from + (to - from) * ((y / k - a) / (b - a)));
      for (let p = y * W * 3, end = p + W * 3; p < end; p++) c.d[p] *= keep;
    }
  }
}
const backs = new Map(); // serveur et hauteur -> { tag, data }
// Peint le fond de l'image `c`. `own` décrit celui d'origine : { w, h, color, halos, banner }, et `veil` si des textes sont posés dessus.
// Renvoie true quand le serveur a choisi le sien : les textes posés dessus demandent alors un cadre pour rester lisibles.
async function paint(c, guild, own) {
  const f = get(guild.id), mine = f.kind !== 'origine', key = `${guild.id}:${own.h}`;
  const tint = !mine ? own.color : f.kind === 'couleur' ? f.color : DARK, halos = (!mine && own.halos) || NONE, opacity = mine ? f.opacity : OPACITY;
  const banner = (mine ? f.kind === 'banniere' : own.banner) ? await bannerOf(guild) : null;
  const what = banner?.img ? banner.url : f.kind === 'image' ? f.at : null;
  const flat = async () => { if (halos.length) await c.backdrop(tint, halos); else c.box(0, 0, own.w, own.h, tint); if (mine && own.veil) veil(c, own); };
  if (!what) { backs.delete(key); await flat(); return mine; }
  const tag = `${what} ${opacity} ${tint}`, kept = backs.get(key);
  backs.delete(key);
  if (kept?.tag === tag) { c.d.set(kept.data); backs.set(key, kept); return mine; }
  const img = banner?.img || await once(`f${guild.id}`, async () => decode(await fs.promises.readFile(imageFile(guild.id)))).catch(e => { console.error('[stats] fond', e.message); return null; });
  if (!img) { await flat(); return mine; }
  await c.backdrop(tint, halos, img, opacity / 100);
  if (mine && own.veil) veil(c, own);
  if (backs.size >= BACKS) backs.delete(backs.keys().next().value); // le moins utilisé s'en va
  backs.set(key, { tag, data: c.d.slice() });
  return mine;
}

module.exports = { OPACITY, get, set, version, hasImage, color, COLORS, viaDiscord, saveImage, imageOf, bannerOf, paint, BACKS, SEEN };
