'use strict';

// Qui est sur le site ou sur l'appli Windows en ce moment (onglet « En direct » des owners).
// Tout reste en mémoire : rien n'est écrit sur le disque, et aucune adresse IP n'est gardée.

const ONLINE_MS = 45000;            // le site et l'appli donnent signe de vie toutes les 15 secondes
const KEEP_MS = 24 * 3600000;       // « Partis » : les dernières 24 heures
const MAX_VISITORS = 500;

const VIEWS = {
  overview: 'Accueil', bots: 'Liste des bots', servers: 'Serveurs', errors: 'Erreurs', blacklist: 'Blacklist', files: 'Fichiers',
  tickets: 'Tickets', createur: 'Créateur de messages', live: 'En direct', sales: 'Ventes', manager: 'Manager', monitor: 'Performances', audit: 'Historique', account: 'Son compte', app: "Réglages de l'appli",
};
const TABS = { apercu: 'aperçu', reglages: 'réglages', config: 'configuration', stats: 'statistiques', perf: 'performances', erreurs: 'erreurs', debug: 'débogage' };

const people = new Map();   // uid -> { since, last, places: Map(id -> { app, view, bot, tab, last }) }
const visitors = new Map(); // id -> dernière activité, sans compte

const idOf = v => (/^[a-z0-9]{6,32}$/i.test(String(v || '')) ? String(v) : null);

function clean(now) {
  for (const [uid, p] of people) {
    for (const [id, x] of p.places) if (now - x.last > ONLINE_MS) p.places.delete(id);
    if (now - p.last > KEEP_MS) people.delete(uid);
  }
  for (const [id, last] of visitors) if (now - last > ONLINE_MS) visitors.delete(id);
}

// Signe de vie d'une page ouverte. `body.id` est un numéro tiré au hasard par la page.
function ping(uid, app, body, now = Date.now()) {
  clean(now);
  const id = idOf(body.id);
  if (!id) return;
  if (!uid) {
    if (body.bye) visitors.delete(id);
    else if (visitors.has(id) || visitors.size < MAX_VISITORS) visitors.set(id, now);
    return;
  }
  visitors.delete(id);
  let p = people.get(uid);
  if (body.bye) { if (p) p.places.delete(id); return; }
  if (!p) people.set(uid, p = { since: now, last: now, places: new Map() });
  if (!p.places.size && now - p.last > ONLINE_MS) p.since = now;
  p.last = now;
  if (!p.places.has(id) && p.places.size >= 10) return;
  p.places.set(id, {
    app, last: now,
    view: Object.hasOwn(VIEWS, body.view) || body.view === 'bot' ? body.view : 'overview',
    bot: body.view === 'bot' && Number.isSafeInteger(body.bot) ? body.bot : null,
    tab: Object.hasOwn(TABS, body.tab) ? body.tab : null,
  });
}

// botName(id, uid) : le nom du bot, ou null si cette personne n'y a pas droit.
function payload(botName, now = Date.now()) {
  clean(now);
  const where = (x, uid) => {
    if (x.view !== 'bot') return VIEWS[x.view];
    const name = x.bot != null ? botName(x.bot, uid) : null;
    return name ? `${name}${x.tab ? `, ${TABS[x.tab]}` : ''}` : 'Un bot';
  };
  const online = [], gone = [];
  for (const [uid, p] of people) {
    if (!p.places.size) { gone.push({ id: uid, last: p.last }); continue; }
    const places = [...p.places.values()].sort((a, b) => b.last - a.last).map(x => ({ app: x.app, page: where(x, uid) }));
    online.push({ id: uid, since: p.since, places });
  }
  return { at: now, online: online.sort((a, b) => a.since - b.since), gone: gone.sort((a, b) => b.last - a.last).slice(0, 20), visitors: visitors.size };
}

module.exports = { ping, payload, _reset: () => { people.clear(); visitors.clear(); } };
