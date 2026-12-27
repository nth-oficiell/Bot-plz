// Équipe du panel : des membres qui ne sont pas owners mais ont certains droits.
// Jamais : manager, fichiers hors des dossiers de bots choisis, maintenance, appli, équipe, suppression ou prolongation de bot, token.
const { data, save } = require('./db');

const RIGHTS = {
  bots: 'Voir, démarrer, arrêter et régler tous les bots',
  errors: 'Voir et vider les erreurs',
  tickets: 'Lire et répondre aux tickets',
  blacklist: 'Gérer la blacklist',
  sales: 'Voir les ventes et rembourser',
  files: 'Modifier les fichiers de certains bots (dossiers choisis)',
};
const fs = require('fs');
const path = require('path');
const BOTS_DIR = path.join(__dirname, '..', 'bots');
// Dossiers de bots qu'on peut confier (sans les bots bloqués).
function botFolders() {
  const blocked = new Set([...require('./botsettings').BLOCKED].map(n => n.toLowerCase()));
  try { return fs.readdirSync(BOTS_DIR, { withFileTypes: true }).filter(d => d.isDirectory() && !blocked.has(d.name.toLowerCase())).map(d => d.name).sort(); } catch { return []; }
}
const foldersOf = uid => (rightsOf(uid).includes('files') && box()[String(uid)]?.folders) || [];
// Le chemin est-il dans un des dossiers confiés à ce membre ?
function folderOk(uid, p) {
  const raw = String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (raw.split('/').some(x => x === '..' || x === '.')) return false;
  const s = path.posix.normalize(raw);
  return foldersOf(uid).some(f => s === `bots/${f}` || s.startsWith(`bots/${f}/`));
}
const box = () => (data.team ??= {});

function rightsOf(uid) { return (uid && box()[String(uid)]?.rights) || []; }

function rightFor(pathname) {
  if (pathname.startsWith('/api/tickets')) return 'tickets';
  if (pathname.startsWith('/api/blacklist')) return 'blacklist';
  if (pathname === '/api/errors' || pathname === '/api/errors/clear') return 'errors';
  if (pathname === '/api/sales' || pathname === '/api/refund') return 'sales';
  if (pathname === '/api/bots' || pathname === '/api/overview' || pathname === '/api/servers' || pathname === '/api/messages' || /^\/api\/bots\/\d+(\/|$)/.test(pathname)) return 'bots';
  return null;
}

function list() {
  return Object.entries(box()).map(([id, m]) => ({ id, name: m.name || id, rights: m.rights, folders: m.folders || [], by: m.by, at: m.at }));
}

/** Ajoute, change ou retire (aucun droit) un membre. */
function setMember(userId, rights, name, actor, folders) {
  const id = String(userId || '').trim();
  if (!/^\d{17,20}$/.test(id)) return { ok: false, error: 'Identifiant Discord invalide.' };
  const r = [...new Set((rights || []).map(String))].filter(k => k in RIGHTS);
  if (!r.length) { delete box()[id]; save(); return { ok: true, message: 'Membre retiré de l’équipe.' }; }
  const allowed = new Set(botFolders());
  const f = r.includes('files') ? [...new Set((folders || []).map(String))].filter(x => allowed.has(x)) : [];
  if (r.includes('files') && !f.length) return { ok: false, error: 'Choisis au moins un dossier de bot pour le droit Fichiers.' };
  box()[id] = { rights: r, folders: f, name: name || box()[id]?.name || id, by: actor.name, at: Date.now() };
  save();
  return { ok: true, message: 'Équipe mise à jour.' };
}

module.exports = { RIGHTS, rightsOf, rightFor, list, setMember, botFolders, foldersOf, folderOk };
