// Équipe du panel : des membres qui ne sont pas owners mais ont certains droits.
// Jamais : manager, fichiers, maintenance, appli, équipe, suppression ou prolongation de bot, token.
const { data, save } = require('./db');

const RIGHTS = {
  bots: 'Voir, démarrer, arrêter et régler tous les bots',
  errors: 'Voir et vider les erreurs',
  tickets: 'Lire et répondre aux tickets',
  blacklist: 'Gérer la blacklist',
  sales: 'Voir les ventes et rembourser',
};
const box = () => (data.team ??= {});

const rightsOf = uid => (uid && box()[String(uid)]?.rights) || [];

function rightFor(pathname) {
  if (pathname.startsWith('/api/tickets')) return 'tickets';
  if (pathname.startsWith('/api/blacklist')) return 'blacklist';
  if (pathname === '/api/errors' || pathname === '/api/errors/clear') return 'errors';
  if (pathname === '/api/sales' || pathname === '/api/refund') return 'sales';
  if (pathname === '/api/bots' || pathname === '/api/overview' || pathname === '/api/servers' || /^\/api\/bots\/\d+(\/|$)/.test(pathname)) return 'bots';
  return null;
}

function list() {
  return Object.entries(box()).map(([id, m]) => ({ id, name: m.name || id, rights: m.rights, by: m.by, at: m.at }));
}

/** Ajoute, change ou retire (aucun droit) un membre. */
function setMember(userId, rights, name, actor) {
  const id = String(userId || '').trim();
  if (!/^\d{17,20}$/.test(id)) return { ok: false, error: 'Identifiant Discord invalide.' };
  const r = [...new Set((rights || []).map(String))].filter(k => k in RIGHTS);
  if (!r.length) { delete box()[id]; save(); return { ok: true, message: 'Membre retiré de l’équipe.' }; }
  box()[id] = { rights: r, name: name || box()[id]?.name || id, by: actor.name, at: Date.now() };
  save();
  return { ok: true, message: 'Équipe mise à jour.' };
}

module.exports = { RIGHTS, rightsOf, rightFor, list, setMember };
