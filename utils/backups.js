'use strict';

// Sauvegardes automatiques : la base du manager, son config.js et les données de chaque bot, dans data/sauvegardes.
// Une archive est un .tar.gz ordinaire : elle s'ouvre aussi à la main, sans le manager.
// Ce fichier est chargé avant config.js et la base (index.js) : rien d'autre que Node en haut.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'data', 'sauvegardes');
const PENDING = path.join(ROOT, 'data', 'restauration.json');
const MAX_FILE = 50 * 1048576;    // un fichier plus gros est laissé de côté, et signalé
const MAX_TOTAL = 400 * 1048576;
const NAME = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-avant)?\.tar\.gz$/;
const SKIP = new Set(['sauvegardes', 'node_modules', 'manager.pid', 'restauration.json', 'vivant.json', 'relance.json', 'intents.json']);
const fail = (status, message) => Object.assign(new Error(message), { status });

// ------------------------------- archive tar -------------------------------

function header(name, size, mtime) {
  const h = Buffer.alloc(512);
  let base = name, prefix = '';
  if (Buffer.byteLength(name) > 100) {
    const cut = [...name.matchAll(/\//g)].map(m => m.index).find(i => Buffer.byteLength(name.slice(i + 1)) <= 100);
    if (cut === undefined || Buffer.byteLength(name.slice(0, cut)) > 155) return null;
    prefix = name.slice(0, cut); base = name.slice(cut + 1);
  }
  const octal = (v, at, len) => h.write(`${Math.floor(v).toString(8).padStart(len - 1, '0')}\0`, at, 'latin1');
  h.write(base, 0); octal(0o600, 100, 8); octal(0, 108, 8); octal(0, 116, 8); octal(size, 124, 12); octal(mtime / 1000, 136, 12);
  h.write('        ', 148, 'latin1'); h.write('0', 156, 'latin1'); h.write('ustar\x0000', 257, 'latin1'); h.write(prefix, 345);
  h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return h;
}

function pack(files) {
  const out = [];
  for (const f of files) out.push(f.head, f.body, Buffer.alloc((512 - f.body.length % 512) % 512));
  out.push(Buffer.alloc(1024));
  return Buffer.concat(out);
}

function unpack(tar) {
  const files = new Map();
  const str = (at, len) => { const b = tar.subarray(at, at + len); const end = b.indexOf(0); return b.subarray(0, end < 0 ? len : end).toString('utf8'); };
  let at = 0;
  while (at + 512 <= tar.length && tar[at]) {
    const size = parseInt(str(at + 124, 12), 8);
    const prefix = str(at + 345, 155);
    if (!Number.isFinite(size) || at + 512 + size > tar.length) throw new Error('archive abîmée');
    files.set((prefix ? `${prefix}/` : '') + str(at, 100), tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  if (!files.size) throw new Error('archive vide');
  return files;
}

// ------------------------------- faire une sauvegarde -------------------------------

const buyerName = () => String(require('../config').buyerFolder || 'Buyer').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
// Mêmes produits que le site : ces bots n'ont pas de pages de données.
const covered = sub => !require('./botsettings').BLOCKED.has(sub.product);
const prefs = () => ({ on: true, keep: 14, copy: false, ...require('./db').data.settings?.backups });

async function walk(rel, found) {
  let list = [];
  try { list = await fs.promises.readdir(path.join(ROOT, rel), { withFileTypes: true }); } catch { return; }
  for (const e of list) {
    if (SKIP.has(e.name) || /\.tmp(-|$)/.test(e.name)) continue;
    if (e.isDirectory()) await walk(`${rel}/${e.name}`, found);
    else if (e.isFile()) found.push(`${rel}/${e.name}`);
  }
}

let making = null;
// Une seule sauvegarde à la fois : les demandes suivantes attendent leur tour.
function make(kind = '') {
  const run = (making || Promise.resolve()).catch(() => {}).then(() => build(kind));
  making = run;
  return run;
}

async function build(kind) {
  const { data, flush, save } = require('./db');
  flush();
  const names = ['config.js'];
  await walk('data', names);
  for (const s of data.subs) if (covered(s)) await walk(`${buyerName()}/${s.id}/data`, names);
  const files = [], left = [];
  let total = 0;
  for (const name of names) {
    try {
      const st = await fs.promises.stat(path.join(ROOT, name));
      if (st.size > MAX_FILE || total + st.size > MAX_TOTAL) { left.push(name); continue; }
      const body = await fs.promises.readFile(path.join(ROOT, name));
      const head = header(name, body.length, st.mtimeMs);
      if (!head) { left.push(name); continue; }
      total += body.length;
      files.push({ head, body });
    } catch (e) { if (e.code !== 'ENOENT') left.push(name); }
  }
  await fs.promises.mkdir(DIR, { recursive: true, mode: 0o700 });
  const packed = await gzip(pack(files));
  const stamp = new Date().toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  const name = `${stamp}${kind === 'avant' ? '-avant' : ''}.tar.gz`;
  const tmp = path.join(DIR, `${name}.tmp-${process.pid}`);
  try {
    await fs.promises.writeFile(tmp, packed, { mode: 0o600 });
    unpack(await gunzip(await fs.promises.readFile(tmp))); // relue avant d'être gardée
    await fs.promises.rename(tmp, path.join(DIR, name));
  } catch (e) { await fs.promises.rm(tmp, { force: true }); throw e; }
  if (left.length) console.warn(`[sauvegarde] ${left.length} fichier(s) trop gros ou illisible(s) laissé(s) de côté : ${left.slice(0, 5).join(', ')}`);
  data.settings ??= {};
  data.settings.backupLeft = left.slice(0, 50);
  save();
  // Les plus anciennes partent. Celle faite juste avant une restauration compte comme les autres.
  for (const old of list().slice(Math.max(3, prefs().keep))) await fs.promises.rm(path.join(DIR, old.name), { force: true });
  return { name, size: packed.length, files: files.length, left };
}

function list() {
  let names = [];
  try { names = fs.readdirSync(DIR).filter(n => NAME.test(n)); } catch {}
  return names.sort().reverse().map(name => {
    const [d, t] = name.split('_');
    return { name, at: Date.parse(`${d}T${t.slice(0, 8).replace(/-/g, ':')}Z`), size: fs.statSync(path.join(DIR, name)).size, before: name.includes('-avant') };
  });
}

function fileOf(name) {
  if (!NAME.test(String(name || '')) || !fs.existsSync(path.join(DIR, name))) throw fail(404, 'Cette sauvegarde n’existe plus.');
  return path.join(DIR, name);
}

// ------------------------------- remettre une sauvegarde -------------------------------

const escaped = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inBots = buyer => new RegExp(`^${escaped(buyer)}/(\\d+)/data/`);
const safe = name => !name.includes('\\') && name.split('/').every(p => p && p !== '.' && p !== '..');

function wanted(files, buyer, bot) {
  const re = inBots(buyer);
  return [...files].filter(([name]) => safe(name) && (bot ? re.exec(name)?.[1] === String(bot) : name === 'config.js' || name.startsWith('data/') || re.test(name)));
}

async function bots(name) {
  const files = unpack(await gunzip(await fs.promises.readFile(fileOf(name))));
  const ids = new Set([...files.keys()].map(n => inBots(buyerName()).exec(n)?.[1]).filter(Boolean));
  return require('./db').data.subs.filter(s => ids.has(String(s.id))).map(s => ({ id: s.id, name: s.name || s.product, product: s.product }));
}

// Les bots gardent leurs données en mémoire et les réécrivent : le changement se fait au prochain démarrage, avant tout le reste.
async function restore(name, bot) {
  const panel = require('./managerpanel');
  if (!panel.canRestart()) throw fail(409, 'Restauration impossible d’ici : le manager ne peut pas redémarrer seul.');
  const file = fileOf(name);
  const id = bot ? Number(bot) : null;
  const n = wanted(unpack(await gunzip(await fs.promises.readFile(file))), buyerName(), id).length;
  if (!n) throw fail(404, 'Cette sauvegarde ne contient rien pour ce bot.');
  // La copie de l'état actuel peut faire partir une vieille sauvegarde : celle qu'on remet est mise à l'abri d'abord.
  const kept = path.join(DIR, `${path.basename(file)}.choisie`);
  await fs.promises.copyFile(file, kept);
  try {
    const { left } = await make('avant');
    await fs.promises.writeFile(PENDING, JSON.stringify({ file: kept, bot: id, buyer: buyerName(), left }), { mode: 0o600 });
  } catch (e) { await fs.promises.rm(kept, { force: true }); throw e; }
  panel.restart();
  return n;
}

const filesIn = rel => {
  let found = [];
  try { found = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); } catch {}
  return found.filter(e => !SKIP.has(e.name)).flatMap(e => e.isDirectory() ? filesIn(`${rel}/${e.name}`) : [`${rel}/${e.name}`]);
};
function setAside(rel, dir) {
  const from = path.join(ROOT, rel), to = path.join(dir, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
  try { fs.renameSync(from, to); } catch { fs.copyFileSync(from, to); fs.rmSync(from); } // autre disque
}

// Appelé en tout premier par index.js. Tout est lu et vérifié avant d'écrire le premier fichier.
function applyPending() {
  if (!fs.existsSync(PENDING)) return null;
  let job = null;
  try {
    job = JSON.parse(fs.readFileSync(PENDING, 'utf8'));
    const files = wanted(unpack(zlib.gunzipSync(fs.readFileSync(job.file))), job.buyer, job.bot);
    if (!files.length) throw new Error('rien à remettre');
    // Les dossiers de données sont remplacés en entier : un fichier créé depuis ne se mélange pas à l'ancien état.
    // Il est mis de côté, pas effacé. Un fichier trop gros pour les sauvegardes reste en place s'il n'est pas remplacé.
    const names = new Set(files.map(([n]) => n)), big = new Set(job.left);
    const dirs = [...new Set(files.map(([n]) => inBots(job.buyer).exec(n)?.[1]).filter(Boolean))].map(id => `${job.buyer}/${id}/data`);
    if (!job.bot) dirs.push('data');
    const extra = dirs.flatMap(filesIn).filter(n => names.has(n) === big.has(n));
    const aside = path.join(DIR, 'mis-de-cote', new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-'));
    for (const n of extra) setAside(n, aside);
    if (extra.length) console.log(`[sauvegarde] ${extra.length} fichier(s) plus récent(s) mis de côté dans ${path.relative(ROOT, aside)}.`);
    for (const [name, body] of files) {
      const to = path.join(ROOT, name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(`${to}.tmp-${process.pid}`, body, { mode: 0o600 });
      fs.renameSync(`${to}.tmp-${process.pid}`, to);
    }
    console.log(`[sauvegarde] ${files.length} fichier(s) remis${job.bot ? ` pour le bot ${job.bot}` : ''}.`);
    return files.length;
  } catch (e) {
    console.error('[sauvegarde] restauration impossible :', e.message);
    return 0;
  } finally {
    fs.rmSync(PENDING, { force: true });
    if (job?.file) fs.rmSync(job.file, { force: true });
  }
}

// ------------------------------- copie en message privé -------------------------------

// Discord refuse les fichiers de plus de 10 Mo envoyés par un bot.
const MAX_SEND = 9.5 * 1048576;
async function send(manager, uid, name) {
  const file = fileOf(name);
  if (fs.statSync(file).size > MAX_SEND) throw fail(413, 'Cette sauvegarde est trop grosse pour un message Discord (10 Mo maximum).');
  try {
    const user = await manager.users.fetch(String(uid));
    const { text, sep, file: joint, v2 } = require('./ui');
    await user.send({ ...v2([text('## Sauvegarde de Glow Bots'), sep(), text('Elle contient les tokens et les données des clients : garde-la pour toi.'), joint(`glow-bots-${name}`)]), files: [{ attachment: file, name: `glow-bots-${name}` }] });
  } catch (e) { throw fail(400, `Envoi impossible : ${e.code === 50007 ? 'tes messages privés sont fermés' : e.message}.`); }
}

// ------------------------------- tous les jours -------------------------------

const DAY = 86400000;
let timer = null, warned = false;
async function tick(manager, now = Date.now()) {
  const p = prefs();
  if (!p.on) return;
  const last = list().find(b => !b.before);
  if (last && now - last.at < DAY) return;
  try {
    const made = await make();
    warned = false;
    console.log(`[sauvegarde] ${made.name}, ${made.files} fichier(s)`);
    const { data, save } = require('./db');
    if (p.copy && now - (data.settings.backupSent || 0) > 7 * DAY) {
      for (const id of require('../config').ownerIds || []) await send(manager, id, made.name).catch(e => console.warn('[sauvegarde]', e.message));
      data.settings.backupSent = now;
      save();
    }
  } catch (e) {
    console.error('[sauvegarde]', e.message);
    if (!warned) { warned = true; await require('./alerts').owners(manager, `La sauvegarde automatique ne marche plus : ${e.message}. Regarde la place libre sur l'hébergeur.`); }
  }
}

function start(manager) {
  if (timer) return;
  const run = () => tick(manager).catch(e => console.error('[sauvegarde]', e.message));
  setTimeout(run, 5 * 60000).unref?.();
  timer = setInterval(run, 30 * 60000);
  timer.unref?.();
}

function payload() {
  const { data } = require('./db');
  return { ...prefs(), list: list(), left: (data.settings?.backupLeft || []).length, canRestore: require('./managerpanel').canRestart() };
}

function configure(body) {
  const { data, save } = require('./db');
  const keep = Number(body.keep);
  if (!Number.isInteger(keep) || keep < 3 || keep > 60) throw fail(400, 'Garde entre 3 et 60 sauvegardes.');
  data.settings ??= {};
  data.settings.backups = { on: body.on === true, keep, copy: body.copy === true };
  save();
}

function remove(name) { fs.rmSync(fileOf(name)); }

module.exports = { applyPending, make, list, bots, restore, send, start, tick, payload, configure, remove, _test: { header, pack, unpack, wanted, DIR, PENDING } };
