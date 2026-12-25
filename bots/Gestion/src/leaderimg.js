// Demande les images de classement à leaderworker.js, qui dessine dans un fil à part :
// une image prend du temps à calculer, et tous les bots tournent dans le même processus.
const path = require('path');
const { Worker } = require('worker_threads');

const TIMEOUT = 25000;
let worker = null;
let seq = 0;
const waiting = new Map();

const available = () => { try { require.resolve('pureimage'); return true; } catch { return false; } };

function close(reason = 'arrêté') {
  const w = worker;
  worker = null;
  for (const job of waiting.values()) { clearTimeout(job.timer); job.reject(new Error(reason)); }
  waiting.clear();
  w?.terminate().catch(() => {});
}

function open() {
  if (worker) return worker;
  const w = worker = new Worker(path.join(__dirname, 'leaderworker.js'), { resourceLimits: { maxOldGenerationSizeMb: 384 } });
  w.unref();
  w.on('message', ({ id, image, moving, error }) => {
    const job = waiting.get(id);
    if (!job) return;
    waiting.delete(id);
    clearTimeout(job.timer);
    if (error) job.reject(new Error(error)); else job.resolve({ image: Buffer.from(image), moving });
  });
  w.on('error', e => { if (worker === w) close(e.message); });
  w.on('exit', () => { if (worker === w) close('le dessin s’est arrêté'); });
  return w;
}

// Renvoie { image, moving } (un PNG, ou un GIF si le fond bouge), ou null si elle n'a pas pu être faite (le classement passe alors en texte).
async function genCard(spec) {
  if (!available()) return null;
  try {
    return await new Promise((resolve, reject) => {
      const w = open(), id = ++seq;
      const timer = setTimeout(() => close('trop long'), TIMEOUT);
      waiting.set(id, { resolve, reject, timer });
      w.postMessage({ id, spec });
    });
  } catch (e) { console.error('[live] image :', e.message); return null; }
}

module.exports = { genCard, available, close };
