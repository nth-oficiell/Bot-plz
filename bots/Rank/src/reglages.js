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
  const c = { id: `c${(++g.n).toString(36)}`, name, desc: clean(desc, 200), roles: [], base: [], keep: false, one: false, acc: [], rk: {} };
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
  for (const id of [...c.roles]) dropRole(gid, c, id);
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
  const cats = store.get(guild.id).cats, given = x => x.base.includes(id) || Object.values(x.rk).some(k => k.add.includes(id));
  const other = cats.find(x => (x !== c || base) && x.roles.includes(id)) || (!base && cats.find(given));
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
// Le rang perd ses réglages, et plus aucun rang ne peut le donner.
// Un accès limité à un rang retiré descend au rang juste en dessous, jamais au-dessus. Sans rang en dessous, il disparaît.
function dropRole(gid, c, id) {
  const at = c.roles.indexOf(id);
  if (at < 0) return `<@&${id}> n’est pas dans **${c.name}**.`;
  const under = c.roles[at - 1] || null;
  c.roles.splice(at, 1);
  delete c.rk[id];
  for (const x of store.get(gid).cats) for (const [role, k] of Object.entries(x.rk)) if (k.can.includes(id)) edit(x, role, { can: k.can.filter(y => y !== id) });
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
  for (const id of [...c.roles]) if (!ids.includes(id)) dropRole(guild.id, c, id);
  return ids.filter(id => !c.roles.includes(id)).map(id => addRole(guild, actor, c, id)).filter(Boolean);
}
function setBase(guild, actor, c, ids) {
  const errors = [], next = [];
  for (const id of ids.slice(0, 10)) { const bad = c.base.includes(id) ? null : badRole(guild, actor, c, id, { base: true }); if (bad) errors.push(bad); else next.push(id); }
  c.base = next;
  store.save();
  return errors;
}

// ---------- Les réglages d'un rang ----------
const EXTRA = 15;
// Sans contrôle : passer par setExtra et setCan, sauf depuis le site qui vérifie tout avant.
function edit(c, role, patch) {
  const k = { add: [], del: [], can: [], ...c.rk[role], ...patch };
  if (k.add.length || k.del.length || k.can.length) c.rk[role] = k; else delete c.rk[role];
  store.save();
}
// Pourquoi ce rôle ne peut pas être ajouté (kind « add ») ou enlevé (« del ») avec ce rang.
function badExtra(guild, actor, c, role, kind, id) {
  const k = ranks.rule(c, role), r = guild.roles.cache.get(id);
  if (k[kind === 'add' ? 'del' : 'add'].includes(id)) return `<@&${id}> est déjà dans les rôles ${kind === 'add' ? 'enlevés' : 'ajoutés'} avec ce rang.`;
  if (kind === 'add') return badRole(guild, actor, c, id, { base: true });
  if (!r || id === guild.id) return 'Ce rôle ne peut pas être enlevé.';
  if (r.managed) return `<@&${id}> appartient à un bot ou aux boosts : Discord ne laisse personne l’enlever.`;
  if (c.roles.includes(id)) return `<@&${id}> est un rang de **${c.name}** : il est déjà remplacé tout seul.`;
  if (c.base.includes(id)) return `<@&${id}> est donné avec tous les rangs de **${c.name}**.`;
  if (r.position >= guild.members.me.roles.highest.position) return `<@&${id}> est au-dessus de mon rôle : place mon rôle plus haut dans les paramètres du serveur.`;
  return actor && !ranks.boss(actor) && r.position >= actor.roles.highest.position ? `<@&${id}> est aussi haut ou plus haut que ton propre rôle.` : null;
}
function setExtra(guild, actor, c, role, kind, ids) {
  if (!c.roles.includes(role)) return ['Ce rang n’est plus dans la catégorie.'];
  const errors = [], next = [], old = ranks.rule(c, role)[kind];
  for (const id of new Set(ids)) {
    const bad = old.includes(id) ? null : next.length >= EXTRA ? `${EXTRA} rôles au maximum.` : badExtra(guild, actor, c, role, kind, id);
    if (bad) errors.push(bad); else next.push(id);
  }
  edit(c, role, { [kind]: next });
  return errors;
}
// Les rangs de la catégorie `other` que ce rang peut donner. Ceux des autres catégories ne bougent pas.
function setCan(guild, actor, c, role, other, ids) {
  if (!c.roles.includes(role)) return ['Ce rang n’est plus dans la catégorie.'];
  const errors = [], old = ranks.rule(c, role).can, next = old.filter(id => !other.roles.includes(id));
  for (const id of other.roles.filter(x => ids.includes(x))) {
    // Sinon, un gérant pourrait faire donner par quelqu'un d'autre un rang plus haut que le sien.
    const high = !old.includes(id) && actor && !ranks.boss(actor) && ranks.gives(other, other.roles.indexOf(id)).some(x => height(guild, x) >= actor.roles.highest.position);
    if (high) errors.push(`<@&${id}> donne un rôle aussi haut ou plus haut que le tien.`); else next.push(id);
  }
  edit(c, role, { can: next });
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
    if (c.roles.includes(id)) { dropRole(gid, c, id); hit = true; }
    for (const [role, k] of Object.entries(c.rk)) if (k.add.includes(id) || k.del.includes(id)) { edit(c, role, { add: k.add.filter(x => x !== id), del: k.del.filter(x => x !== id) }); hit = true; }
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
  for (const id of new Set(g.cats.flatMap(c => [...c.roles, ...c.base, ...Object.values(c.rk).flatMap(k => [...k.add, ...k.del])]))) if (!guild.roles.cache.has(id)) forgetRole(guild.id, id);
}

module.exports = { MAX_CATS, MAX_ROLES, MAX_ACCESS, NAME, badName, badRole, create, rename, describe, remove, move, addRole, dropRole, moveRole, setRoles, setBase, EXTRA, edit, setExtra, setCan, grant, revoke, setAccess, setPeople, forgetRole, sweep };
