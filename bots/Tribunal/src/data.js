// Tout ce que le tribunal retient d'un serveur (data/tribunal.json).
const store = require('./store').open('tribunal.json', () => ({
  n: { sig: 0, dem: 0, fic: 0 }, // derniers numéros donnés
  sig: {}, dem: {}, fic: {},     // signalements, demandes de ban, fiches, par numéro
  last: {}, trolls: {}, warns: {}, inv: {}, cls: {},
}));

const objet = v => v && typeof v === 'object' && !Array.isArray(v);
const vus = new WeakSet();
function get(gid) {
  const g = store.get(gid);
  if (!vus.has(g)) { // un fichier abîmé à la main ne doit rien faire planter
    for (const k of ['n', 'sig', 'dem', 'fic', 'last', 'trolls', 'warns', 'inv', 'cls']) if (!objet(g[k])) g[k] = {};
    for (const k of ['sig', 'dem', 'fic']) {
      for (const [n, x] of Object.entries(g[k])) {
        if (!objet(x) || x.n !== Number(n)) delete g[k][n];
        else if (!Array.isArray(x.proofs)) x.proofs = [];
      }
      g.n[k] = Math.max(Number(g.n[k]) || 0, 0, ...Object.keys(g[k]).map(Number));
    }
    vus.add(g);
  }
  return g;
}
const liste = (gid, k) => Object.values(get(gid)[k]);
const MAX = 3000;
// Ajoute une entrée avec son numéro. Les plus vieilles entrées closes partent au-delà de MAX.
function ajoute(gid, k, x) {
  const g = get(gid), n = ++g.n[k];
  g[k][n] = { ...x, n };
  const closes = Object.values(g[k]).filter(e => e.state !== 'attente');
  if (closes.length > MAX) for (const e of closes.slice(0, closes.length - MAX)) delete g[k][e.n];
  store.save();
  return g[k][n];
}
const trouve = (gid, k, n) => get(gid)[k][Number(n)] || null;

module.exports = { get, liste, ajoute, trouve, save: store.save };
