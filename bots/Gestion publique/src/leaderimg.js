// Demande les images de classement à leaderworker.js, qui dessine dans un fil à part :
// une image prend du temps à calculer, et tous les bots tournent dans le même processus.
// Un seul fil pour tous les bots, fermé dès qu'il n'a plus rien à faire : ouvert, il garde environ 100 Mo.
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

const TIMEOUT = 25000;
const IDLE = 2000;
const FILE = path.join(__dirname, 'leaderworker.js');
// Partagé entre les copies de ce bot, qui ont chacune leur propre code.
const shared = globalThis.__glowLeader ||= { worker: null, tail: Promise.resolve(), left: 0, idle: null, photos: new Map(), fits: new Map() };

const available = () => { try { require.resolve('pureimage'); return true; } catch { return false; } };

function close() {
  clearTimeout(shared.idle);
  const w = shared.worker;
  shared.worker = null;
  w?.terminate().catch(() => {});
}

// Les photos sont gardées telles que Discord les envoie : quelques Ko chacune.
async function photo(url) {
  if (shared.photos.has(url)) return shared.photos.get(url);
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (shared.photos.size >= 300) shared.photos.delete(shared.photos.keys().next().value);
    shared.photos.set(url, buf);
    return buf;
  } catch { return null; } // une photo ratée est redemandée à l'image suivante
}

function run(spec) {
  return new Promise((resolve, reject) => {
    if (!shared.worker) {
      const w = shared.worker = new Worker(FILE, { resourceLimits: { maxOldGenerationSizeMb: 384 } });
      w.unref();
      w.on('exit', () => { if (shared.worker === w) shared.worker = null; });
    }
    const w = shared.worker;
    const end = (error, value) => {
      clearTimeout(timer);
      w.off('message', got); w.off('error', bad); w.off('exit', gone);
      if (error) reject(error); else resolve(value);
    };
    const got = m => m.error ? end(new Error(m.error)) : end(null, m);
    const bad = e => { close(); end(e); };
    const gone = () => end(new Error('le dessin s’est arrêté'));
    const timer = setTimeout(() => { close(); end(new Error('trop long')); }, TIMEOUT);
    w.on('message', got); w.on('error', bad); w.on('exit', gone);
    w.postMessage(spec);
  });
}

// Renvoie { image, moving } (un PNG, ou un GIF si le fond bouge), ou null si elle n'a pas pu être faite (le classement passe alors en texte).
async function genCard(spec) {
  if (!available()) return null;
  shared.left++;
  const job = shared.tail.then(async () => {
    clearTimeout(shared.idle);
    const urls = [...new Set(spec.rows.flatMap(r => r.people.map(p => p.avatar)).filter(Boolean))];
    const photos = Object.fromEntries(await Promise.all(urls.map(async u => [u, await photo(u)])));
    // Le nombre d'images qui donnait un GIF assez léger la dernière fois : pas besoin de le rechercher.
    const key = spec.bgFile ? `${spec.bgFile}:${fs.statSync(spec.bgFile, { throwIfNoEntry: false })?.mtimeMs}:${spec.opacity}` : '';
    const r = await run({ ...spec, photos, fit: shared.fits.get(key) || 0 });
    if (r.moving) { if (shared.fits.size > 100) shared.fits.clear(); shared.fits.set(key, r.fit); }
    return { image: Buffer.from(r.image), moving: r.moving };
  });
  shared.tail = job.catch(() => {});
  try { return await job; }
  catch (e) { console.error('[live] image :', e.message); return null; }
  finally { if (!--shared.left) { clearTimeout(shared.idle); shared.idle = setTimeout(close, IDLE); shared.idle.unref?.(); } }
}

module.exports = { genCard, available };
