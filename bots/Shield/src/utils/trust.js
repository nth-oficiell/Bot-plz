// Les membres épargnés, module par module. « protections » : la confiance pour les sécurités du serveur, à part de l'anti-spam.
const db = require('./db');
const MODS = require('../settings/modules');

const LABELS = { all: 'tous les modules', protections: 'les protections du serveur', ...Object.fromEntries(Object.entries(MODS).map(([id, d]) => [id, d.label])) };
const names = (list) => (list || []).map((id) => LABELS[id]).filter(Boolean).join(', ');

// Première visite : la liste de Gestion est reprise avant d’être montrée ou changée.
function all(guildId) { require('./protections').read(guildId); return db.guild(guildId).whitelist; }
const list = (guildId) => Object.entries(all(guildId)).filter(([, l]) => l.length).map(([id, l]) => [id, names(l)]);
const trusted = (guildId, id) => Boolean(all(guildId)[id]?.some((x) => x === 'all' || x === 'protections'));

function add(guildId, id, mod = 'protections') {
  const w = all(guildId), l = (w[id] ||= []);
  if (!l.includes(mod)) l.push(mod);
  db.save();
}
// Sans module : la personne n'est plus épargnée du tout.
function remove(guildId, id, mod) {
  const w = all(guildId), l = mod ? (w[id] || []).filter((x) => x !== mod) : [];
  if (l.length) w[id] = l; else delete w[id];
  db.save();
}

module.exports = { LABELS, names, all, list, trusted, add, remove };
