// Les données du bot, par serveur, dans data/rank.json.
//   cats  : [{ id, name, desc, roles: [du plus bas au plus haut], base: [rôles donnés avec chaque rang], keep, one, acc: [{ id, max }], rk }]
//           one : liée aux autres catégories « one » : un seul rang parmi elles, la première de la liste est la plus haute
//           rk : { <rôle d'un rang>: { add: [rôles donnés avec lui], del: [rôles enlevés avec lui], can: [rangs qu'il peut donner, de toutes les catégories] } }
//   all   : rôles et membres qui peuvent utiliser /rank dans toutes les catégories
//   managers : rôles et membres qui peuvent aussi régler le bot
//   temp  : rangs temporaires en cours ; hist : derniers changements ; setup : les choix faits dans /setup et de quoi l'annuler (setup.js)
const fs = require('fs');
const path = require('path');
const { dataDir } = require('./botconfig');

const HIST = 500;
const FILE = path.join(dataDir(), 'rank.json');
const fresh = () => ({ n: 0, cats: [], all: [], managers: [], log: null, ann: null, annText: '', dm: true, reason: false, hier: true, board: null, temp: [], hist: [], setup: null });

const ready = new WeakSet(); // serveurs déjà complétés : toujours le même objet, pour ne perdre aucun changement
let db = null, timer = null;
function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) {
    // Un fichier abîmé est mis de côté, jamais écrasé.
    if (e.code !== 'ENOENT') { console.error('[rank] rank.json illisible :', e.message); try { fs.copyFileSync(FILE, `${FILE}.illisible-${Date.now()}`); } catch {} }
    db = {};
  }
  if (!db || typeof db !== 'object' || Array.isArray(db)) db = {};
  return db;
}
function get(gid) {
  const all = load(), g = (all[gid] ||= fresh());
  if (!ready.has(g)) { for (const [k, v] of Object.entries(fresh())) g[k] ??= v; for (const c of g.cats) c.rk ??= {}; ready.add(g); }
  return g;
}
function write() {
  clearTimeout(timer); timer = null;
  try { fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(db)); fs.renameSync(`${FILE}.tmp`, FILE); } catch (e) { console.error('[rank] sauvegarde', e.message); }
}
function save() {
  if (timer) return;
  timer = setTimeout(write, 400);
  timer.unref?.();
}
function note(gid, entry) {
  const g = get(gid);
  g.hist.push(entry);
  if (g.hist.length > HIST) g.hist.splice(0, g.hist.length - HIST);
  save();
}

// Avant un arrêt ou un redémarrage : ce qui attend encore est écrit tout de suite.
function flush() {
  const cur = require.cache[__filename];
  if (cur && cur !== module) { flushHooks.delete(flush); return; }
  if (timer) write();
}
const flushHooks = (globalThis.__botFlushHooks ||= new Set());
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}
flushHooks.add(flush);

module.exports = { get, save, note, flush, all: load };
