// Lance une commande (slash, préfixe) ou répond à un bouton, un menu ou un formulaire.
const { MessageFlags } = require('discord.js');
const store = require('./store');
const ranks = require('./ranks');
const reglages = require('./reglages');
const ecrans = require('./ecrans');
const annonces = require('./annonces');
const cmds = require('./cmds');
const setup = require('./setup');
const ui = require('./ui');
const botconfig = require('./botconfig');

const RANKING = new Set(['rank', 'rankup', 'derank', 'unrank', 'historique']);
const granted = (client, ctx, name) => RANKING.has(name) && client.commandGranted?.(ctx, name) === true;
const NO_STAFF = 'Cette commande est réservée aux gérants des rangs et aux administrateurs.';
const NO_ADMIN = 'Seul un administrateur du serveur peut choisir les gérants.';
const refused = (c, m) => (c.admin && !ranks.admin(m) ? NO_ADMIN : c.staff && !ranks.manager(m) ? NO_STAFF : null);
const oops = e => { console.error('[rank]', e); return ui.note(globalThis.__glowWhy?.(e) || 'Une erreur est survenue. Réessaie dans un instant.'); };

// La raison donnée avec /rank, gardée un quart d'heure pour les menus qui suivent.
const reasons = new Map();
const keepReason = (guild, by) => (target, text) => {
  const key = `${guild.id}:${by}:${target}`;
  if (text) reasons.set(key, { text, at: Date.now() }); else reasons.delete(key);
  for (const [k, r] of reasons) if (Date.now() - r.at > 15 * 60000) reasons.delete(k);
};
const reasonOf = (guild, by, target) => { const r = reasons.get(`${guild.id}:${by}:${target}`); return r && Date.now() - r.at < 15 * 60000 ? r.text : ''; };

const UNITS = { m: 60e3, min: 60e3, h: 3600e3, j: 864e5, d: 864e5, s: 6048e5, sem: 6048e5, semaine: 6048e5, semaines: 6048e5, mois: 30 * 864e5 };
function duration(text) {
  const m = /^(\d{1,4})\s*(min|mois|semaines?|sem|m|h|j|d|s)$/i.exec(String(text || '').trim());
  const ms = m ? Number(m[1]) * UNITS[m[2].toLowerCase()] : 0;
  return ms >= 60e3 && ms <= 366 * 864e5 ? ms : null;
}
const BAD_TIME = 'Durée non comprise. Exemples : `2h`, `7j`, `2sem`, `1mois` (un an au maximum).';

// ---------- Slash ----------
// Remplit les options d'après ce que Discord envoie. Renvoie { o } ou { error }.
async function fromSlash(opts, i) {
  const o = {};
  for (const x of opts || []) {
    const raw = x.type === 'user' ? i.options.getUser(x.name) : x.type === 'users' ? i.options.getMentionable(x.name) : x.type === 'role' ? i.options.getRole(x.name)
      : x.type === 'channel' ? i.options.getChannel(x.name) : x.type === 'page' ? i.options.getInteger(x.name) : i.options.getString(x.name);
    if (raw === null || raw === undefined) continue;
    if (x.type === 'user') { o[x.name] = await ranks.member(i.guild, raw.id); if (!o[x.name]) return { error: 'Cette personne n’est pas sur le serveur.' }; }
    else if (x.type === 'users' || x.type === 'role') o[x.name] = raw.id;
    else if (x.type === 'cat') { o[x.name] = ranks.findCat(i.guild.id, raw); if (!o[x.name]) return { error: `Aucune catégorie ne s’appelle « ${ui.short(raw, 60)} ».` }; }
    else if (x.type === 'rang') { const r = findRank(i.guild, o.categorie, raw); if (!r) return { error: `Aucun rang ne s’appelle « ${ui.short(raw, 60)} »${o.categorie ? ` dans **${o.categorie.name}**` : ''}.` }; o[x.name] = r; }
    else if (x.type === 'duree') { o[x.name] = duration(raw); if (!o[x.name]) return { error: BAD_TIME }; }
    else o[x.name] = typeof raw === 'string' ? raw.trim() : raw;
  }
  return { o };
}
const pool = (guild, c) => (c ? [c] : store.get(guild.id).cats).flatMap(x => x.roles);
function findRank(guild, c, text) {
  const all = pool(guild, c), id = String(text).replace(/^<@&(\d+)>$/, '$1');
  return all.includes(id) ? id : all.find(r => ranks.flat(ranks.roleName(guild, r)) === ranks.flat(text)) || null;
}

function slash(name) {
  const c = cmds.C[name];
  return {
    data: cmds.slashData(c),
    async execute(i) {
      if (!i.guild) return i.reply(ui.quiet(ui.note('Cette commande marche seulement sur un serveur.')));
      const no = refused(c, i.member);
      if (no) return i.reply(ui.quiet(ui.note(no)));
      await i.deferReply(c.staff || c.admin ? { flags: MessageFlags.Ephemeral } : {});
      const d = c.subs ? c.subs[i.options.getSubcommand()] : c;
      let out;
      try {
        const { o, error } = await fromSlash(d.opts, i);
        out = error ? ui.note(error) : await d.run({ guild: i.guild, member: i.member, channel: i.channel, prefix: botconfig.prefix(), granted: granted(i.client, i, name), keep: keepReason(i.guild, i.user.id) }, o);
      } catch (e) { out = oops(e); }
      return i.editReply(out);
    },
    async autocomplete(i) {
      const f = i.options.getFocused(true), q = ranks.flat(f.value), g = i.guild && store.get(i.guild.id);
      if (!g) return i.respond([]);
      const give = !c.staff && !c.admin && c.cat === 'rank', ok = granted(i.client, i, name);
      const cats = give ? ranks.catsFor(i.member, ok) : g.cats;
      let list;
      if (f.name === 'categorie') list = cats.map(x => [x.name, x.id]);
      else {
        const picked = ranks.findCat(i.guild.id, i.options.getString('categorie') || ''), from = picked ? cats.filter(x => x === picked) : cats;
        list = from.flatMap(x => (give ? ranks.allowed(i.member, x, ok) : [...x.roles]).reverse().map(r => [picked ? ranks.roleName(i.guild, r) : `${ranks.roleName(i.guild, r)} (${x.name})`, r]));
      }
      return i.respond(list.filter(([n]) => ranks.flat(n).includes(q)).slice(0, 25).map(([n, value]) => ({ name: ui.short(n, 100), value })));
    },
  };
}

// ---------- Préfixe ----------
const ID = /^(?:<(?:@!?|@&|#))?(\d{17,20})>?$/;
// Le plus long début de phrase qui correspond : les noms de catégories et de rôles peuvent avoir des espaces.
function longest(words, test) {
  for (let n = Math.min(words.length, 8); n > 0; n--) { const hit = test(words.slice(0, n).join(' ')); if (hit) { words.splice(0, n); return hit; } }
  return null;
}
async function fromWords(opts, words, guild) {
  const o = {};
  for (const x of opts || []) {
    const n = ID.exec(words[0] || '')?.[1];
    let v = null;
    if (x.type === 'user') { v = n && await ranks.member(guild, n); if (n && !v) return { error: 'Cette personne n’est pas sur le serveur.' }; if (v) words.shift(); }
    else if (x.type === 'users') { if (n && (guild.roles.cache.has(n) || await ranks.member(guild, n))) { v = n; words.shift(); } }
    else if (x.type === 'role') v = n && guild.roles.cache.has(n) ? (words.shift(), n) : longest(words, t => guild.roles.cache.find(r => ranks.flat(r.name) === ranks.flat(t))?.id);
    else if (x.type === 'channel') { v = n && guild.channels.cache.get(n); if (v) words.shift(); }
    else if (x.type === 'cat') v = longest(words, t => ranks.findCat(guild.id, t));
    else if (x.type === 'rang') v = longest(words, t => findRank(guild, o.categorie, t));
    else if (x.type === 'duree') { v = duration(words[0]); if (v) words.shift(); }
    else if (x.type === 'page') { v = /^\d{1,2}$/.test(words[0] || '') && Number(words[0]) > 0 ? Number(words.shift()) : null; }
    else { v = words.splice(0).join(' ').slice(0, x.max || 300); }
    if (v) o[x.name] = v;
    else if (x.need) return { missing: x };
  }
  return { o, rest: words };
}

async function prefix(message, client) {
  const p = botconfig.prefix();
  if (!message.content?.toLowerCase().startsWith(p.toLowerCase())) return;
  const words = message.content.slice(p.length).trim().split(/\s+/).filter(Boolean), name = Object.hasOwn(cmds.ALIASES, (words[0] || '').toLowerCase()) && cmds.ALIASES[words.shift().toLowerCase()];
  if (!name) return;
  const c = cmds.C[name];
  if (client.commandGate && !(await client.commandGate(message, name))) return;
  const send = x => message.channel.send(x).catch(e => console.error('[rank] envoi', e.message));
  const member = message.member || await ranks.member(message.guild, message.author.id);
  if (!member) return;
  const no = refused(c, member);
  if (no) return send(ui.note(no));
  let d = c;
  if (c.subs) {
    const s = (words.shift() || '').toLowerCase();
    d = Object.entries(c.subs).find(([k, x]) => k === s || x.alias?.includes(s))?.[1];
    if (!d) return send(ui.screen({ title: `${p}${c.name}`, sub: c.desc, blocks: [cmds.usage(c, p)] }));
  }
  try {
    const { o, missing, rest } = await fromWords(d.opts, words, message.guild);
    if (missing || rest?.length) {
      const what = missing ? (missing.type === 'cat' && store.get(message.guild.id).cats.length ? `Il manque la catégorie : ${store.get(message.guild.id).cats.map(x => `\`${x.name}\``).join(', ')}.` : `Il manque : **${missing.name}** (${missing.desc}).`) : `Je n’ai pas compris « ${ui.short(rest.join(' '), 80)} ».`;
      return send(ui.note(`${what}\n${cmds.usage(c.subs ? { name: `${c.name} ${Object.keys(c.subs).find(k => c.subs[k] === d)}`, desc: d.desc, opts: d.opts } : c, p)}`));
    }
    return send(await d.run({ guild: message.guild, member, channel: message.channel, prefix: p, granted: granted(client, message, name), keep: keepReason(message.guild, message.author.id) }, o));
  } catch (e) { return send(oops(e)); }
}

// ---------- Boutons, menus et formulaires ----------
const ask = () => [['r', 'Raison', { long: true, max: 300, placeholder: 'Notée dans les logs' }]];

async function interaction(i) {
  if (!i.guild || !i.customId?.startsWith('rk:')) return;
  const [, act, by, a, b, x] = i.customId.split(':'), guild = i.guild, gid = guild.id;
  if (by !== i.user.id) return i.reply(ui.quiet(ui.note('Seule la personne qui a lancé la commande peut utiliser ce menu.')));
  const show = async make => { await i.deferUpdate(); let p; try { p = await make(); } catch (e) { p = oops(e); } return i.editReply(p); };

  if (act === 'help') return show(() => cmds.help(by, botconfig.prefix(), i.values[0]));
  if (act === 'list') return show(async () => { const c = ranks.cat(gid, i.values[0]); if (c) await guild.members.fetch().catch(() => {}); return ecrans.list(guild, by, c); });
  if (act === 'hist') return cmds.sees({ member: i.member, granted: granted(i.client, i, 'historique') }) ? show(() => ecrans.history(guild, by, a, Number(b) || 0)) : i.reply(ui.quiet(ui.note('Tu n’as plus accès à l’historique.')));

  // Le panneau de /rank : a = membre, b = catégorie, x = rang.
  if (['cat', 'set', 'up', 'down', 'off'].includes(act)) {
    const c = ranks.cat(gid, act === 'cat' ? i.values[0] : b), ok = granted(i.client, i, 'rank');
    const role = act === 'set' ? x || i.values?.[0] : null;
    const form = i.isModalSubmit?.() ? i.fields.getTextInputValue('r').trim() : '';
    const reason = form || reasonOf(guild, by, a);
    if (act !== 'cat' && c && store.get(gid).reason && !reason) return i.showModal(ui.modal(ecrans.id(act, by, a, b, ...(role ? [role] : [])), 'Pourquoi ce changement ?', ask()));
    return show(async () => {
      const done = act === 'cat' || !c ? null : await ranks.change({ guild, actor: i.member, granted: ok, targetId: a, c, to: act === 'set' ? role : act === 'off' ? null : act, reason });
      if (done?.ok) reasons.delete(`${gid}:${by}:${a}`); // une raison sert à un seul changement
      const said = done?.text || (act === 'cat' ? null : 'Cette catégorie n’existe plus.');
      const target = await ranks.member(guild, a);
      return target ? ecrans.rank({ guild, actor: i.member, granted: ok, target, c: done?.c || c, said }) : ui.note('Cette personne n’est plus sur le serveur.');
    });
  }

  // Tout le reste règle le bot.
  if (!ranks.manager(i.member)) return i.reply(ui.quiet(ui.note(NO_STAFF)));
  if (act === 'mng' && !ranks.admin(i.member)) return i.reply(ui.quiet(ui.note(NO_ADMIN)));
  if (act === 'setup') return show(() => setup.act({ guild, member: i.member, by, what: a, arg: b, values: [...(i.values || [])], wait: t => i.editReply(ui.note(t)) }));
  const g = store.get(gid), field = k => i.fields.getTextInputValue(k).trim(), form = Boolean(i.isModalSubmit?.());
  if (act === 'new' && !form) return i.showModal(ui.modal(ecrans.id('new', by), 'Créer une catégorie', [['n', 'Nom', { max: reglages.NAME, placeholder: 'Modération' }], ['d', 'Description', { max: 200, optional: true }]]));
  if (act === 'txt' && !form) return i.showModal(ui.modal(ecrans.id('txt', by), 'Texte des annonces', [['t', '{membre} {rang} {categorie} {serveur}', { long: true, max: 1000, optional: true, value: g.annText || annonces.DEFAULT }]]));
  const c = ranks.cat(gid, act === 'open' && i.values ? i.values[0] : a);
  if (act === 'ren' && !form && c) return i.showModal(ui.modal(ecrans.id('ren', by, a), 'Nom et description', [['n', 'Nom', { max: reglages.NAME, value: c.name }], ['d', 'Description', { max: 200, optional: true, value: c.desc }]]));

  return show(async () => {
    const problems = list => (list.length ? `Pas ajouté :\n${[...new Set(list)].map(l => `- ${l}`).join('\n')}` : null);
    switch (act) {
      case 'conf': return ecrans.config(guild, by);
      case 'gen': return ecrans.general(guild, by);
      case 'ppl': return ecrans.people(guild, by);
      case 'new': { const r = reglages.create(gid, field('n'), field('d')); return r.error ? ecrans.config(guild, by, r.error) : ecrans.category(guild, by, r.c, 'Catégorie créée. Choisis maintenant ses rôles.'); }
      case 'opts': {
        const locked = !ranks.boss(i.member) && g.hier !== i.values.includes('hier');
        for (const [k] of ecrans.OPTIONS) if (k !== 'hier' || !locked) g[k] = i.values.includes(k);
        store.save();
        return ecrans.general(guild, by, locked ? 'Seul le propriétaire du serveur ou un owner du bot peut changer la hiérarchie.' : 'Options enregistrées.');
      }
      case 'log': case 'ann': g[act] = i.values[0] || null; store.save(); return ecrans.general(guild, by, 'Salon enregistré.');
      case 'txt': g.annText = field('t') === annonces.DEFAULT ? '' : field('t'); store.save(); return ecrans.general(guild, by, 'Texte enregistré.');
      case 'board': {
        if (!i.values[0]) { annonces.removeBoard(guild); return ecrans.general(guild, by, 'La liste du staff est retirée.'); }
        try { await annonces.post(guild, guild.channels.cache.get(i.values[0])); } catch (e) { return ecrans.general(guild, by, globalThis.__glowWhy?.(e) || 'Je ne peux pas écrire dans ce salon.'); }
        return ecrans.general(guild, by, 'La liste du staff est envoyée.');
      }
      case 'all': case 'mng': reglages.setPeople(guild, act === 'all' ? 'all' : 'managers', i.values); return ecrans.people(guild, by, 'Accès enregistrés.');
    }
    if (!c) return ecrans.config(guild, by, 'Cette catégorie n’existe plus.');
    // Les réglages d'un rang : b = le rang, x = la catégorie des rangs qu'il peut donner.
    if (['pick', 'rup', 'rdn', 'can', 'cans', 'add', 'rem'].includes(act)) {
      const role = b || i.values[0];
      if (!c.roles.includes(role)) return ecrans.category(guild, by, c, 'Ce rang n’est plus dans la catégorie.');
      const other = ranks.cat(gid, act === 'cans' ? i.values[0] : x);
      if ((act === 'can' || act === 'cans') && !other) return ecrans.rang(guild, by, c, role, 'Cette catégorie n’existe plus.');
      if (act === 'cans') return ecrans.can(guild, by, c, role, other);
      if (act === 'can') {
        const said = problems(reglages.setCan(guild, i.member, c, role, other, [...i.values])) || 'Enregistré.';
        return other === c ? ecrans.rang(guild, by, c, role, said) : ecrans.can(guild, by, c, role, other, said);
      }
      if (act === 'add' || act === 'rem') return ecrans.rang(guild, by, c, role, problems(reglages.setExtra(guild, i.member, c, role, act === 'add' ? 'add' : 'del', [...i.values])) || 'Rôles enregistrés, pour les prochains changements de rang.');
      if (act !== 'pick') { reglages.moveRole(c, role, c.roles.indexOf(role) + (act === 'rup' ? 1 : -1)); annonces.refresh(guild); }
      return ecrans.rang(guild, by, c, role);
    }
    const back = said => { annonces.refresh(guild); return ecrans.category(guild, by, c, said); };
    switch (act) {
      case 'ren': { const bad = reglages.rename(gid, c, field('n')); reglages.describe(c, field('d')); return back(bad || 'Nom et description enregistrés.'); }
      case 'roles': return back(problems(reglages.setRoles(guild, i.member, c, [...i.values])) || 'Rangs enregistrés.');
      case 'base': return back(problems(reglages.setBase(guild, i.member, c, [...i.values])) || 'Rôles communs enregistrés. Ils seront donnés aux prochains changements de rang.');
      case 'acc': reglages.setAccess(guild, c, [...i.values]); return back('Accès enregistrés.');
      case 'keep': case 'one': c[act] = i.values[0] === '1'; store.save(); return back('Enregistré, pour les prochains changements de rang.');
      case 'cup': reglages.move(gid, c, g.cats.indexOf(c) - 1); return back();
      case 'lim': return ecrans.limit(guild, by, c, i.values[0]);
      case 'max': if (c.acc.some(p => p.id === b)) reglages.grant(guild, c, b, i.values[0] === '*' ? null : i.values[0]); return ecrans.limit(guild, by, c, b);
      case 'del': return ecrans.confirm(guild, by, c);
      case 'delyes': reglages.remove(gid, c); annonces.refresh(guild); return ecrans.config(guild, by, `La catégorie **${c.name}** est supprimée.`);
      default: return ecrans.category(guild, by, c);
    }
  });
}

module.exports = { slash, prefix, interaction, duration, fromWords };
