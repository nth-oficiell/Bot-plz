// Le cœur du bot : qui peut donner quel rang, et comment un rang est donné, monté, descendu ou enlevé.
const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const ui = require('./ui');

const flat = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const why = e => globalThis.__glowWhy?.(e) || (e.code === 50013 ? 'Il me manque la permission **Gérer les rôles**, ou mon rôle est trop bas.' : 'Discord a refusé le changement. Réessaie dans un instant.');

// ---------- Catégories et rangs ----------
const cat = (gid, id) => store.get(gid).cats.find(c => c.id === id) || null;
const findCat = (gid, text) => { const t = flat(text); return store.get(gid).cats.find(c => flat(c.name) === t) || cat(gid, String(text)); };
const roleName = (guild, id) => guild.roles.cache.get(id)?.name || 'Rôle supprimé';
// Le rang d'un membre dans une catégorie : sa place dans l'échelle, -1 s'il n'en a pas.
const level = (m, c) => c.roles.findLastIndex(id => m.roles.cache.has(id));
// L'échelle entière, du rang le plus bas au plus haut : celle de la catégorie, ou de toutes les catégories liées avec elle. [{ c, id }]
const ladder = (gid, c) => (c.one ? store.get(gid).cats.filter(x => x.one).reverse() : [c]).flatMap(x => x.roles.map(id => ({ c: x, id })));
const spot = (m, list) => list.findLastIndex(x => m.roles.cache.has(x.id));
// Le rang d'après ('up') ou d'avant ('down') dans l'échelle. Sans rang, on commence au premier de la catégorie.
const step = (list, from, c, to) => (to === 'down' ? from - 1 : from < 0 ? list.findIndex(x => x.c === c) : from + 1);
const catOfRole = (gid, id) => store.get(gid).cats.find(c => c.roles.includes(id)) || null;

// ---------- Qui a le droit ----------
const is = (m, id) => m.id === id || m.roles.cache.has(id);
const boss = m => m.id === m.guild.ownerId || Boolean(m.client?.botOwner?.(m.id));
const admin = m => boss(m) || m.permissions.has(P.Administrator);
const manager = m => admin(m) || store.get(m.guild.id).managers.some(id => is(m, id));
// Les réglages d'un rang : { add, del, can }.
const NONE = Object.freeze({ add: [], del: [], can: [] });
const rule = (c, id) => ({ ...NONE, ...c.rk?.[id] });
// Les rangs que cette personne peut donner grâce au rang qu'elle a.
const byRank = m => new Set(store.get(m.guild.id).cats.flatMap(c => c.roles.filter(id => m.roles.cache.has(id)).flatMap(id => rule(c, id).can)));
// Les rangs de la catégorie que cette personne peut donner, du plus bas au plus haut. granted : accès donné depuis le bot Gestion.
function allowed(m, c, granted = false) {
  if (granted || manager(m) || store.get(m.guild.id).all.some(id => is(m, id))) return [...c.roles];
  const max = Math.max(-1, ...c.acc.filter(a => is(m, a.id)).map(a => (a.max ? c.roles.indexOf(a.max) : c.roles.length - 1))), own = byRank(m);
  return c.roles.filter((id, k) => k <= max || own.has(id));
}
const catsFor = (m, granted) => store.get(m.guild.id).cats.filter(c => allowed(m, c, granted).length);

// Pourquoi ce changement est refusé (null : permis). to : place du nouveau rang dans la catégorie, -1 pour l'enlever. old : son rang actuel, { c, id }.
function refusal(actor, target, c, to, granted, old) {
  if (boss(actor)) return null;
  const g = store.get(actor.guild.id), list = allowed(actor, c, granted);
  if (!list.length) return `Tu n’as pas accès à la catégorie **${c.name}**.`;
  if (target.id === actor.id) return 'Tu ne peux pas changer ton propre rang.';
  if (target.id === actor.guild.ownerId) return 'Le rang du propriétaire du serveur ne peut être changé que par lui.';
  if (old && !allowed(actor, old.c, granted).includes(old.id)) return `<@${target.id}> est <@&${old.id}>, un rang que tu ne peux pas gérer.`;
  if (to >= 0 && !list.includes(c.roles[to])) {
    const fromBottom = list.every((id, k) => id === c.roles[k]);
    return `Dans **${c.name}**, tu peux donner ${fromBottom ? `un rang jusqu’à <@&${list.at(-1)}>` : `seulement ${list.map(id => `<@&${id}>`).join(', ')}`}.`;
  }
  if (!g.hier) return null;
  const top = actor.roles.highest.position;
  if (target.roles.highest.position >= top) return `<@${target.id}> a un rôle aussi haut ou plus haut que le tien.`;
  // Un rang choisi exprès dans les réglages du sien peut être donné même s'il est aussi haut.
  if (to < 0) return null;
  const own = byRank(actor), high = (own.has(c.roles[to]) ? held(c, to).filter(id => !own.has(id)) : gives(c, to)).find(id => (actor.guild.roles.cache.get(id)?.position ?? 0) >= top);
  return high ? `<@&${high}> est aussi haut ou plus haut que ton propre rôle.` : null;
}

// ---------- Changer un rang ----------
const queue = new Map(); // un changement à la fois par membre
const recent = new Map(); // « serveur:membre » -> le membre tel que Discord vient de le renvoyer, avant que le cache soit à jour
const keyOf = (guild, id) => `${guild.id}:${id}`;
async function member(guild, id) {
  const r = recent.get(keyOf(guild, id));
  if (r && Date.now() - r.at < 5000) return r.m;
  return guild.members.cache.get(id) || guild.members.fetch(id).catch(() => null);
}
const seen = (guild, id) => { recent.delete(keyOf(guild, id)); };
function inLine(key, fn) {
  const p = (queue.get(key) || Promise.resolve()).then(fn, fn);
  const end = p.catch(() => {}).then(() => { if (queue.get(key) === end) queue.delete(key); });
  queue.set(key, end);
  return p;
}

// Les rangs portés à cette place : un seul, ou aussi ceux du dessous si la catégorie les garde.
const held = (c, to) => (to < 0 ? [] : c.keep ? c.roles.slice(0, to + 1) : [c.roles[to]]);
// Tous les rôles donnés avec ce rang : le rang, les rôles communs de la catégorie et les siens.
const gives = (c, to) => (to < 0 ? [] : [...new Set([...held(c, to), ...c.base, ...held(c, to).flatMap(id => rule(c, id).add)])]);
// Les rôles qu'un membre doit en plus à ses rangs dans la catégorie, d'après les rôles qu'il porte.
function extras(c, has) {
  const mine = c.roles.filter(id => has.has(id));
  return mine.length ? [...c.base, ...mine.flatMap(id => rule(c, id).add)] : [];
}
// Les rôles que le membre aura à la fin, et ce qui change.
function plan(guild, target, c, to) {
  const cats = store.get(guild.id).cats, cur = new Set([...target.roles.cache.keys()].filter(id => id !== guild.id));
  const want = gives(c, to), del = held(c, to).flatMap(id => rule(c, id).del).filter(id => !want.includes(id));
  const mine = new Set(ladder(guild.id, c).map(x => x.id)), next = new Set([...cur].filter(id => !mine.has(id)));
  for (const id of want) next.add(id);
  for (const id of del) next.delete(id);
  // Un rôle venu d'un ancien rang part, sauf si un rang d'une autre catégorie le donne aussi.
  const stay = new Set([...want, ...cats.filter(x => x !== c).flatMap(x => extras(x, next))]);
  for (const id of cats.flatMap(x => extras(x, cur))) if (!stay.has(id)) next.delete(id);
  // Un rang d'une autre catégorie enlevé par celui-ci.
  const lost = cats.filter(x => x !== c && !(x.one && c.one)).map(x => [x, x.roles.findLast(id => cur.has(id)), x.roles.findLast(id => next.has(id))]).filter(([, a, b]) => a !== b);
  return { add: [...next].filter(id => !cur.has(id)), out: [...cur].filter(id => !next.has(id)), next: [...next], lost };
}
function blocked(guild, ids) {
  if (!ids.length) return null;
  if (!guild.members.me.permissions.has(P.ManageRoles)) return 'Il me manque la permission **Gérer les rôles**.';
  const gone = ids.find(id => !guild.roles.cache.has(id));
  if (gone) return 'Un rôle de cette catégorie a été supprimé du serveur. Retire-le avec `/config`.';
  const high = ids.find(id => !guild.roles.cache.get(id).editable);
  return high ? `Je ne peux pas toucher à <@&${high}> : place mon rôle au-dessus dans les paramètres du serveur.` : null;
}

// to : n° d'un rôle de la catégorie, null pour enlever le rang, 'up' ou 'down'. Sans actor, c'est le bot qui agit (fin d'un rang temporaire).
// Entre catégories liées, 'up' et 'down' passent de l'une à l'autre. Renvoie { ok, text, from, to, c }.
function change({ guild, actor = null, granted = false, targetId, c, to, reason = '', ms = 0 }) {
  return inLine(keyOf(guild, targetId), async () => {
    const no = text => ({ ok: false, text });
    const g = store.get(guild.id), target = await member(guild, targetId);
    if (!target) return no('Cette personne n’est pas sur le serveur.');
    if (!g.cats.includes(c)) return no('Cette catégorie n’existe plus.');
    const all = ladder(guild.id, c);
    if (!all.length) return no(`La catégorie **${c.name}** n’a pas encore de rang. Ajoute des rôles avec \`/config\`.`);
    const from = to === null && level(target, c) < 0 ? -1 : spot(target, all), at = to === 'up' || to === 'down' ? step(all, from, c, to) : all.findIndex(x => x.id === to);
    if (to === 'up' && at >= all.length) return no(`<@${target.id}> est déjà au rang le plus haut de **${all.at(-1).c.name}**.`);
    if (to === 'down' && !from) return no(`<@${target.id}> est déjà au premier rang de **${all[0].c.name}**. Pour l’enlever : \`/unrank\`.`);
    if (from < 0 && (to === 'down' || to === null)) return no(`<@${target.id}> n’a pas de rang dans **${c.name}**.`);
    if (to !== null && at < 0) return no('Ce rang n’est plus dans la catégorie.');
    c = (all[at] || all[from]).c; // la catégorie du nouveau rang, ou celle du rang enlevé
    const next = at < 0 ? -1 : c.roles.indexOf(all[at].id), refused = actor && refusal(actor, target, c, next, granted, all[from]);
    if (refused) return no(refused);
    if (actor && g.reason && !reason) return no('Une raison est demandée sur ce serveur : ajoute-la à la fin de ta commande.');
    const p = plan(guild, target, c, next), same = at === from;
    if (same && !p.add.length && !p.out.length && !ms) return no(`<@${target.id}> a déjà ce rang.`);
    const stop = blocked(guild, [...p.add, ...p.out]);
    if (stop) return no(stop);
    const by = actor?.id || null;
    if (p.add.length || p.out.length) {
      try {
        const m = await target.roles.set(p.next, ui.short(`${by ? `Rank par ${actor.user.username}` : 'Fin du rang temporaire'}${reason ? ` : ${reason}` : ''}`, 500));
        recent.set(keyOf(guild, target.id), { m: m || target, at: Date.now() });
        if (recent.size > 200) for (const [k, r] of recent) if (Date.now() - r.at > 5000) recent.delete(k);
      } catch (e) { return no(why(e)); }
    }
    const near = new Set(all.map(x => x.c.id)), mine = t => t.u === target.id && near.has(t.c);
    const was = g.temp.find(mine), role = next < 0 ? null : c.roles[next], old = from < 0 ? null : all[from].id;
    g.temp = g.temp.filter(t => !mine(t));
    const until = ms && role ? Date.now() + ms : 0;
    if (until) g.temp.push({ u: target.id, c: c.id, to: role, back: was ? was.back : same ? null : old, at: until });
    store.note(guild.id, { t: Date.now(), u: target.id, by, c: c.name, from: old && roleName(guild, old), to: role && roleName(guild, role), r: reason || undefined, x: until || undefined });
    for (const [x, a, b] of p.lost) store.note(guild.id, { t: Date.now(), u: target.id, by, c: x.name, from: roleName(guild, a), to: b ? roleName(guild, b) : null, r: `Enlevé avec le rang ${roleName(guild, role)}` });
    const more = { add: p.add.filter(id => id !== role), out: p.out.filter(id => id !== old) };
    const done = { ok: true, c, from: old, to: role, up: at > from, until, more, text: sentence(target, c, old, role, until) };
    require('./annonces').changed(guild, target, c, { ...done, by, reason });
    return done;
  });
}
function sentence(target, c, from, to, until) {
  const who = `<@${target.id}>`, end = until ? `, jusqu’au ${ui.when(until, 'f')}` : '';
  if (!to) return `${who} n’est plus <@&${from}> (**${c.name}**).`;
  if (from === to) return `${who} reste <@&${to}> (**${c.name}**)${end}.`;
  return from ? `${who} passe de <@&${from}> à <@&${to}> (**${c.name}**)${end}.` : `${who} est maintenant <@&${to}> (**${c.name}**)${end}.`;
}

// Fin des rangs temporaires : le membre retrouve son rang d'avant.
async function tick(client) {
  const now = Date.now();
  for (const [gid, g] of Object.entries(store.all())) {
    const due = (g.temp || []).filter(t => t.at <= now), guild = due.length && client.guilds.cache.get(gid);
    if (!guild || guild.available === false) continue;
    for (const t of due) {
      const c = cat(gid, t.c), m = c && await guild.members.fetch(t.u).catch(e => (e.code === 10007 ? null : undefined));
      if (m === undefined && c) continue; // Discord ne répond pas : on réessaie plus tard
      // Parti, catégorie supprimée ou rang changé à la main entre-temps : plus rien à faire.
      if (!m || !g.temp.includes(t) || c.roles[level(m, c)] !== t.to) { g.temp = g.temp.filter(x => x !== t); store.save(); continue; }
      const r = await change({ guild, targetId: t.u, c, to: ladder(gid, c).some(x => x.id === t.back) ? t.back : null, reason: 'Fin du rang temporaire' });
      if (r.ok) continue;
      console.warn(`[rank] fin d'un rang temporaire impossible (${guild.name}) : ${r.text}`);
      if (g.temp.includes(t)) { t.at = now + 10 * 60000; store.save(); }
    }
  }
}

module.exports = { flat, cat, findCat, catOfRole, roleName, level, ladder, spot, step, boss, admin, manager, rule, gives, allowed, catsFor, refusal, change, member, seen, tick };
