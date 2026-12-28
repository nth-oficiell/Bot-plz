// Changer les catégories, leurs rôles et les accès. Sert aux commandes, au panneau /config et au site.
// Chaque fonction renvoie un texte d'erreur, ou null si c'est fait.
const store = require('./store');
const ranks = require('./ranks');

const MAX_CATS = 20, MAX_ROLES = 25, MAX_ACCESS = 25, NAME = 50;
const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

function badName(gid, name, except = null) {
  if (!name) return 'Donne un nom à la catégorie.';
  const other = ranks.findCat(gid, name);
  return other && other !== except ? `La catégorie **${other.name}** existe déjà.` : null;
}
function create(gid, rawName, desc = '') {
  const g = store.get(gid), name = clean(rawName, NAME), bad = badName(gid, name);
  if (bad) return { error: bad };
  if (g.cats.length >= MAX_CATS) return { error: `${MAX_CATS} catégories au maximum.` };
  const c = { id: `c${(++g.n).toString(36)}`, name, desc: clean(desc, 200), roles: [], base: [], keep: false, acc: [] };
  g.cats.push(c);
  store.save();
  return { c };
}
function rename(gid, c, rawName) {
  const name = clean(rawName, NAME), bad = badName(gid, name, c);
  if (bad) return bad;
  c.name = name;
  store.save();
  return null;
}
function describe(c, text) { c.desc = clean(text, 200); store.save(); return null; }
function remove(gid, c) {
  const g = store.get(gid);
  g.cats = g.cats.filter(x => x !== c);
  g.temp = g.temp.filter(t => t.c !== c.id);
  store.save();
  return null;
}
const place = (list, x, to) => { const at = list.indexOf(x); if (at < 0) return; list.splice(at, 1); list.splice(Math.max(0, Math.min(to, list.length)), 0, x); };
function move(gid, c, to) { place(store.get(gid).cats, c, to); store.save(); return null; }

// Pourquoi ce rôle ne peut pas servir ici. actor : la personne qui règle (null : le site, réservé au propriétaire du bot).
function badRole(guild, actor, c, id, { base = false } = {}) {
  const r = guild.roles.cache.get(id);
  if (!r || id === guild.id) return 'Ce rôle ne peut pas être un rang.';
  if (r.managed) return `<@&${id}> appartient à un bot ou aux boosts : Discord ne laisse personne le donner.`;
  if (r.position >= guild.members.me.roles.highest.position) return `<@&${id}> est au-dessus de mon rôle : place mon rôle plus haut dans les paramètres du serveur.`;
  // Sinon, quelqu'un pourrait se faire donner par le bot un rôle qu'il n'a pas le droit de donner lui-même.
  if (actor && !ranks.boss(actor) && r.position >= actor.roles.highest.position) return `<@&${id}> est aussi haut ou plus haut que ton propre rôle.`;
  const other = store.get(guild.id).cats.find(x => (x !== c || base) && x.roles.includes(id)) || (!base && store.get(guild.id).cats.find(x => x.base.includes(id)));
  return other ? `<@&${id}> sert déjà dans la catégorie **${other.name}**.` : null;
}
const height = (guild, id) => guild.roles.cache.get(id)?.position ?? 0;
// Ajoute un rang : à la place donnée (1 = le plus bas), sinon là où le rôle se trouve dans l'ordre du serveur.
function addRole(guild, actor, c, id, at = null) {
  if (c.roles.includes(id)) return `<@&${id}> est déjà dans **${c.name}**.`;
  const bad = badRole(guild, actor, c, id);
  if (bad) return bad;
  if (c.roles.length >= MAX_ROLES) return `${MAX_ROLES} rangs au maximum par catégorie.`;
  const above = c.roles.findIndex(x => height(guild, x) > height(guild, id));
  c.roles.splice(at ? Math.min(at - 1, c.roles.length) : above < 0 ? c.roles.length : above, 0, id);
  store.save();
  return null;
}
// Un accès limité à un rang retiré descend au rang juste en dessous, jamais au-dessus. Sans rang en dessous, il disparaît.
function dropRole(c, id) {
  const at = c.roles.indexOf(id);
  if (at < 0) return `<@&${id}> n’est pas dans **${c.name}**.`;
  const under = c.roles[at - 1] || null;
  c.roles.splice(at, 1);
  c.acc = c.acc.filter(a => a.max !== id || under).map(a => (a.max === id ? { ...a, max: under } : a));
  store.save();
  return null;
}
function moveRole(c, id, to) {
  if (!c.roles.includes(id)) return `<@&${id}> n’est pas dans **${c.name}**.`;
  place(c.roles, id, to);
  store.save();
  return null;
}
// Remplace toute la liste : l'ordre déjà choisi est gardé, les nouveaux se rangent à leur hauteur. Renvoie les refus.
function setRoles(guild, actor, c, ids) {
  for (const id of [...c.roles]) if (!ids.includes(id)) dropRole(c, id);
  return ids.filter(id => !c.roles.includes(id)).map(id => addRole(guild, actor, c, id)).filter(Boolean);
}
function setBase(guild, actor, c, ids) {
  const errors = [], next = [];
  for (const id of ids.slice(0, 10)) { const bad = c.base.includes(id) ? null : badRole(guild, actor, c, id, { base: true }); if (bad) errors.push(bad); else next.push(id); }
  c.base = next;
  store.save();
  return errors;
}

// ---------- Accès ----------
function grant(guild, c, id, max = null) {
  if (id === guild.id) return 'Tout le monde ne peut pas avoir cet accès : choisis un rôle ou un membre.';
  if (max && !c.roles.includes(max)) return `<@&${max}> n’est pas dans **${c.name}**.`;
  const old = c.acc.find(a => a.id === id);
  if (old) old.max = max;
  else if (c.acc.length >= MAX_ACCESS) return `${MAX_ACCESS} accès au maximum par catégorie.`;
  else c.acc.push({ id, max });
  store.save();
  return null;
}
function revoke(c, id) {
  if (!c.acc.some(a => a.id === id)) return 'Cet accès n’existe pas.';
  c.acc = c.acc.filter(a => a.id !== id);
  store.save();
  return null;
}
// La limite déjà choisie est gardée pour ceux qui restent.
function setAccess(guild, c, ids) {
  c.acc = [...new Set(ids)].filter(id => id !== guild.id).slice(0, MAX_ACCESS).map(id => c.acc.find(a => a.id === id) || { id, max: null });
  store.save();
}
// key : « all » (toutes les catégories) ou « managers » (règlent aussi le bot).
function setPeople(guild, key, ids) {
  store.get(guild.id)[key] = [...new Set(ids)].filter(id => id !== guild.id).slice(0, MAX_ACCESS);
  store.save();
}

// Un rôle supprimé du serveur sort de partout.
function forgetRole(gid, id) {
  const g = store.get(gid);
  let hit = false;
  for (const c of g.cats) {
    if (c.roles.includes(id)) { dropRole(c, id); hit = true; }
    if (c.base.includes(id) || c.acc.some(a => a.id === id)) { c.base = c.base.filter(x => x !== id); c.acc = c.acc.filter(a => a.id !== id); hit = true; }
  }
  for (const k of ['all', 'managers']) if (g[k].includes(id)) { g[k] = g[k].filter(x => x !== id); hit = true; }
  if (hit) store.save();
  return hit;
}
// Les rôles supprimés pendant que le bot était éteint.
function sweep(guild) {
  if (guild.available === false || !guild.roles.cache.size) return;
  const g = store.get(guild.id);
  for (const id of new Set(g.cats.flatMap(c => [...c.roles, ...c.base]))) if (!guild.roles.cache.has(id)) forgetRole(guild.id, id);
}

module.exports = { MAX_CATS, MAX_ROLES, MAX_ACCESS, NAME, badName, badRole, create, rename, describe, remove, move, addRole, dropRole, moveRole, setRoles, setBase, grant, revoke, setAccess, setPeople, forgetRole, sweep };
