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
const catOfRole = (gid, id) => store.get(gid).cats.find(c => c.roles.includes(id)) || null;

// ---------- Qui a le droit ----------
const is = (m, id) => m.id === id || m.roles.cache.has(id);
const boss = m => m.id === m.guild.ownerId || Boolean(m.client?.botOwner?.(m.id));
const admin = m => boss(m) || m.permissions.has(P.Administrator);
const manager = m => admin(m) || store.get(m.guild.id).managers.some(id => is(m, id));
// Jusqu'à quel rang cette personne peut aller dans la catégorie (-1 : aucun droit). granted : accès donné depuis le bot Gestion.
function cap(m, c, granted = false) {
  if (granted || manager(m) || store.get(m.guild.id).all.some(id => is(m, id))) return c.roles.length ? c.roles.length - 1 : -1;
  return Math.max(-1, ...c.acc.filter(a => is(m, a.id)).map(a => (a.max ? c.roles.indexOf(a.max) : c.roles.length - 1)));
}
const catsFor = (m, granted) => store.get(m.guild.id).cats.filter(c => cap(m, c, granted) >= 0);

// Pourquoi ce changement est refusé (null : permis). to : place du nouveau rang, -1 pour l'enlever.
function refusal(actor, target, c, to, granted) {
  if (boss(actor)) return null;
  const g = store.get(actor.guild.id), max = cap(actor, c, granted), from = level(target, c);
  if (max < 0) return `Tu n’as pas accès à la catégorie **${c.name}**.`;
  if (target.id === actor.id) return 'Tu ne peux pas changer ton propre rang.';
  if (target.id === actor.guild.ownerId) return 'Le rang du propriétaire du serveur ne peut être changé que par lui.';
  if (from > max) return `<@${target.id}> a un rang plus haut que ceux que tu peux gérer.`;
  if (to > max) return `Dans **${c.name}**, tu peux donner un rang jusqu’à <@&${c.roles[max]}>.`;
  if (!g.hier) return null;
  const top = actor.roles.highest.position;
  if (target.roles.highest.position >= top) return `<@${target.id}> a un rôle aussi haut ou plus haut que le tien.`;
  const high = to < 0 ? null : [...(c.keep ? c.roles.slice(0, to + 1) : [c.roles[to]]), ...c.base].find(id => (actor.guild.roles.cache.get(id)?.position ?? 0) >= top);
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

// Les rôles que le membre aura à la fin, et ce qui change.
function plan(guild, target, c, to) {
  const want = to < 0 ? [] : [...(c.keep ? c.roles.slice(0, to + 1) : [c.roles[to]]), ...c.base];
  // Un rôle commun reste s'il vient aussi d'un rang d'une autre catégorie.
  const held = new Set(store.get(guild.id).cats.filter(x => x !== c && level(target, x) >= 0).flatMap(x => x.base));
  const cur = [...target.roles.cache.keys()].filter(id => id !== guild.id);
  const out = cur.filter(id => (c.roles.includes(id) || c.base.includes(id)) && !want.includes(id) && !held.has(id));
  const add = want.filter(id => !cur.includes(id));
  return { add, out, next: [...cur.filter(id => !out.includes(id)), ...add] };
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
// Renvoie { ok, text, from, to }.
function change({ guild, actor = null, granted = false, targetId, c, to, reason = '', ms = 0 }) {
  return inLine(keyOf(guild, targetId), async () => {
    const no = text => ({ ok: false, text });
    const g = store.get(guild.id), target = await member(guild, targetId);
    if (!target) return no('Cette personne n’est pas sur le serveur.');
    if (!g.cats.includes(c)) return no('Cette catégorie n’existe plus.');
    if (!c.roles.length) return no(`La catégorie **${c.name}** n’a pas encore de rang. Ajoute des rôles avec \`/config\`.`);
    const from = level(target, c);
    let next = to === 'up' ? from + 1 : to === 'down' ? from - 1 : to === null ? -1 : c.roles.indexOf(to);
    if (to === 'up' && next >= c.roles.length) return no(`<@${target.id}> est déjà au rang le plus haut de **${c.name}**.`);
    if (to === 'down' && from < 0) return no(`<@${target.id}> n’a pas de rang dans **${c.name}**.`);
    if (to === 'down' && !from) return no(`<@${target.id}> est déjà au premier rang de **${c.name}**. Pour l’enlever : \`/unrank\`.`);
    if (to !== null && next < 0) return no('Ce rang n’est plus dans la catégorie.');
    if (to === null && from < 0) return no(`<@${target.id}> n’a pas de rang dans **${c.name}**.`);
    const refused = actor && refusal(actor, target, c, next, granted);
    if (refused) return no(refused);
    if (actor && g.reason && !reason) return no('Une raison est demandée sur ce serveur : ajoute-la à la fin de ta commande.');
    const p = plan(guild, target, c, next), same = next === from;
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
    const was = g.temp.find(t => t.u === target.id && t.c === c.id), role = next < 0 ? null : c.roles[next], old = from < 0 ? null : c.roles[from];
    g.temp = g.temp.filter(t => t !== was);
    const until = ms && role ? Date.now() + ms : 0;
    if (until) g.temp.push({ u: target.id, c: c.id, to: role, back: was ? was.back : same ? null : old, at: until });
    store.note(guild.id, { t: Date.now(), u: target.id, by, c: c.name, from: old && roleName(guild, old), to: role && roleName(guild, role), r: reason || undefined, x: until || undefined });
    const done = { ok: true, from: old, to: role, up: next > from, until, text: sentence(target, c, old, role, until) };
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
      const r = await change({ guild, targetId: t.u, c, to: c.roles.includes(t.back) ? t.back : null, reason: 'Fin du rang temporaire' });
      if (r.ok) continue;
      console.warn(`[rank] fin d'un rang temporaire impossible (${guild.name}) : ${r.text}`);
      if (g.temp.includes(t)) { t.at = now + 10 * 60000; store.save(); }
    }
  }
}

module.exports = { flat, cat, findCat, catOfRole, roleName, level, boss, admin, manager, cap, catsFor, refusal, change, member, seen, tick };
