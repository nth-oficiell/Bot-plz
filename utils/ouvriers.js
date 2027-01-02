// Fils à part pour le travail lourd (images, photos) : tous les bots tournent dans le même processus, et un dessin fait là
// les ferait tous attendre. Chaque fil garde ses polices et ses lettres en mémoire (environ 60 Mo), pour aller plus vite ensuite.
// Les bots passent par globalThis.__glowOuvriers (voir src/toile.js de Stats, Games, Tribunal et Gestion).
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');

const MAX = Math.min(3, Math.max(1, (os.availableParallelism?.() || os.cpus().length) - 1)); // un cœur reste libre pour les bots
const TROP_LONG = 20_000;
const REPOS = 60_000, REPOS_PREMIER = 30 * 60_000; // le premier fil reste prêt une demi-heure, les autres une minute

const fils = [];
let suivant = 1;

function fermer(f) {
  clearTimeout(f.repos);
  const k = fils.indexOf(f);
  if (k >= 0) fils.splice(k, 1);
  for (const t of f.taches.values()) { clearTimeout(t.timer); t.non(new Error('le dessin s’est arrêté')); }
  f.taches.clear();
  f.worker.terminate().catch(() => {});
}
function ouvrir() {
  const f = { worker: new Worker(path.join(__dirname, 'ouvrier.js'), { resourceLimits: { maxOldGenerationSizeMb: 512 } }), taches: new Map(), repos: null };
  f.worker.unref();
  f.worker.on('message', ({ n, erreur, resultat }) => {
    const t = f.taches.get(n);
    if (!t) return;
    f.taches.delete(n); clearTimeout(t.timer);
    if (erreur) t.non(new Error(erreur)); else t.oui(resultat);
    if (f.taches.size) return;
    f.worker.unref();
    clearTimeout(f.repos);
    f.repos = setTimeout(() => fermer(f), fils[0] === f ? REPOS_PREMIER : REPOS);
    f.repos.unref?.();
  });
  f.worker.on('error', e => { console.error('[images]', e.message); fermer(f); });
  f.worker.on('exit', () => fermer(f));
  fils.push(f);
  return f;
}
// Le fil le moins occupé ; un nouveau s'ouvre quand tous travaillent.
function choisir() {
  const libre = fils.find(f => !f.taches.size);
  return libre || (fils.length < MAX ? ouvrir() : fils.reduce((a, b) => (b.taches.size < a.taches.size ? b : a)));
}
function demander(tache) {
  return new Promise((oui, non) => {
    const f = choisir(), n = suivant++;
    clearTimeout(f.repos);
    const timer = setTimeout(() => fermer(f), TROP_LONG);
    timer.unref?.();
    f.taches.set(n, { oui, non, timer });
    f.worker.ref();
    f.worker.postMessage({ n, ...tache });
  });
}

const api = {
  // L'image décrite par ses traits : un PNG, ou les couleurs brutes avec fin = 'cliche'.
  dessin: (file, w, h, traits, fin = 'png') => demander({ type: 'dessin', file, w, h, traits, fin }).then(r => (fin === 'png' ? Buffer.from(r.buffer, r.byteOffset, r.byteLength) : r)),
  // Une photo lue : { width, height, data }.
  photo: (file, buf, under) => demander({ type: 'photo', file, buf, under }),
};
function installer() { globalThis.__glowOuvriers = api; }
const etat = () => ({ fils: fils.length, max: MAX, taches: fils.reduce((n, f) => n + f.taches.size, 0) });
const arreter = () => { for (const f of [...fils]) fermer(f); };

module.exports = { ...api, installer, etat, arreter };
