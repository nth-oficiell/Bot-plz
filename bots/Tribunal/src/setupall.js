// /setupall : prépare tout le bot d'un coup (salons, rôles, réglages, panneaux), d'après src/plan.js.
// Rien ne change avant le clic, ce qui est déjà réglé reste, et tout peut être annulé pendant une heure.
//   plan = { intro, cat (sa catégorie), icon, parts: [{ key, label, desc, show(x), look(x), run(x) }], plus(x, by) et fin(x, by) : des menus et un bouton en plus, undo(guild, u),
//     roles: [{ key, field (le réglage), label, ask, name (créé s'il n'y en a pas), none, find(x) }] }
//   look(x) rend { ok, text } sans rien changer (ok : déjà réglé). run(x) règle et rend la phrase du résultat.
const { ChannelType: T, OverwriteType, PermissionFlagsBits: P } = require('discord.js');
const kit = require('./kit');
const run = require('./run');
const noms = require('./noms');
const botconfig = require('./botconfig');
const reglages = require('./reglages');
const plan = require('./plan');
const store = require('./store').open('setupall.json', () => ({ off: [], choix: {}, panneaux: {}, undo: null }));

const UNDO_MS = 3600_000, REASON = 'setupall';
const MOD = [P.BanMembers, P.KickMembers, P.ModerateMembers];
const TALK = [P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads, P.AddReactions];
const MINE = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks, P.AttachFiles];
const COPIED = [P.ViewChannel, P.ReadMessageHistory, P.UseApplicationCommands, P.AttachFiles, ...TALK];
// « ⚖️・𝐓𝐫𝐢𝐛𝐮𝐧𝐚𝐥 » et « tribunal » se lisent pareil : ni emoji, ni accents, ni police fantaisie.
const SMALL = Object.fromEntries([...'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ'].map((c, n) => [c, 'abcdefghijklmnopqrstuvwyz'[n]]));
const plain = s => [...String(s || '').normalize('NFKD').toLowerCase()].map(c => SMALL[c] || c).join('').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
const everyone = (ch, bit) => { const r = ch.guild?.roles?.cache.get(ch.guild.id); return !r || !!ch.permissionsFor?.(r)?.has(bit); };
const cmd = key => `\`${botconfig.prefix()}${noms.nameOf(key)}\``;
const conf = gid => store.get(gid);
const undoable = c => (c.undo && Date.now() - c.undo.at < UNDO_MS ? c.undo : null);

// Les nouveaux salons s'écrivent comme les anciens (« 🎫・tickets », « ┃tickets »…).
function style(channels, icon) {
  const seen = {};
  let emoji = 0, parts = 0;
  for (const ch of channels) {
    const m = ch.name.match(/^((?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\uFE0F\u200D])*)([^\p{L}\p{N}\p{Extended_Pictographic}]{0,2})/u);
    if (!m?.[0]) continue;
    parts++;
    if (m[1]) emoji++;
    seen[m[2]] = (seen[m[2]] || 0) + 1;
  }
  if (!channels.length || parts < channels.length / 2) return base => base;
  const sep = Object.entries(seen).sort((a, b) => b[1] - a[1])[0][0], withIcon = emoji >= parts / 2;
  return base => `${withIcon ? icon : ''}${sep}${base}`;
}

// ---------- Ce qu'une partie du plan peut utiliser ----------
function context(guild, client) {
  const c = conf(guild.id), g = reglages.get(guild.id), me = guild.members.me, all = [...guild.channels.cache.values()];
  const can = bit => !!me?.permissions?.has(bit), ok = bits => bits.filter(can); // Discord refuse un réglage que le bot n'a pas lui-même
  const text = all.filter(ch => ch.type === T.GuildText || ch.type === T.GuildAnnouncement), named = style(text, plan.icon);
  const x = { guild, client, c, g, can, notes: new Set() };
  x.here = id => (id && guild.channels.cache.get(id)) || null;
  x.role = id => (id && guild.roles.cache.get(id)) || null;
  // Le salon de discussion du serveur : un nouveau salon public est visible des mêmes personnes, et rangé à côté.
  const known = [/\bgeneral\b/, /\b(discussions?|tchat|chat|blabla)\b/, /reglement|annonce/].map(re => text.filter(ch => re.test(plain(ch.name)) && !/staff|modo|admin|\blogs?\b/.test(plain(ch.name)))).flat();
  const model = known.find(ch => everyone(ch, P.ViewChannel)) || known[0];
  x.near = () => model?.parentId || undefined;
  // Ouvert aux membres ? Sur un serveur où il faut un rôle pour voir les salons, ce sont les rôles sans pouvoir qui voient la discussion.
  const open = (ch, bit) => {
    if (everyone(ch, bit)) return true;
    if (model && everyone(model, P.ViewChannel)) return false;
    return roles().some(r => !r.permissions?.any?.([P.Administrator, ...MOD]) && !Object.values(x.roles).flat().includes(r.id) && (!model || model.permissionsFor?.(r)?.has(P.ViewChannel)) && ch.permissionsFor?.(r)?.has(bit));
  };
  // Un salon reconnu par son nom, où le bot peut écrire. `hidden` : un salon que les membres voient n'est jamais pris pour un salon privé, et l'inverse.
  x.room = (words, hidden, bits = []) => {
    const ok_ = ch => !/\blogs?\b|archive/.test(plain(ch.name)) && open(ch, P.ViewChannel) !== hidden && bits.every(b => open(ch, b)) && ch.permissionsFor?.(me)?.has([P.ViewChannel, P.SendMessages]);
    return words.map(re => text.find(ch => re.test(plain(ch.name)) && ok_(ch))).find(Boolean) || null;
  };
  x.voices = () => all.filter(ch => ch.type === T.GuildVoice && ch.id !== guild.afkChannelId && open(ch, P.ViewChannel) && open(ch, P.Connect));
  // Les rôles de modération, sans ceux des administrateurs (ils ont déjà accès à tout) ni ceux des bots.
  const roles = () => [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position);
  x.staff = (words, perms = MOD) => {
    const list = roles().filter(r => !r.permissions?.has?.(P.Administrator)), byPerm = list.filter(r => r.permissions?.any?.(perms));
    return (byPerm.length ? byPerm : list.filter(r => words.test(plain(r.name)))).map(r => r.id).slice(0, 10);
  };
  x.byName = words => roles().filter(r => words.test(plain(r.name)));
  // Ce qui a été choisi dans le menu, sinon ce qui est déjà réglé, sinon ce que le bot reconnaît.
  x.roles = {};
  for (const r of plan.roles) {
    const has = ids => ids?.filter(id => guild.roles.cache.has(id)), set = has(g[r.field]);
    x.roles[r.key] = has(c.choix[r.key]) || (set?.length ? set : r.find(x));
  }
  x.priv = (ids, quiet) => [
    { id: guild.id, type: OverwriteType.Role, deny: ok([P.ViewChannel]) },
    ...(me ? [{ id: me.id, type: OverwriteType.Member, allow: ok(MINE) }] : []),
    ...[...new Set(ids)].map(id => ({ id, type: OverwriteType.Role, allow: ok([P.ViewChannel, P.ReadMessageHistory]), deny: quiet ? ok(TALK) : [] })),
  ];
  // Les droits d'un nouveau salon public. `quiet` : personne n'y écrit.
  x.pub = quiet => {
    const out = new Map();
    for (const o of model?.permissionOverwrites?.cache?.values() || []) {
      const pick = bits => ok(COPIED).filter(b => bits?.has?.(b) && !(quiet && TALK.includes(b)));
      out.set(o.id, { id: o.id, type: o.type, allow: pick(o.allow), deny: pick(o.deny) });
    }
    const all_ = out.get(guild.id) || { id: guild.id, type: OverwriteType.Role, allow: [], deny: [] };
    if (quiet) all_.deny = [...new Set([...all_.deny, ...ok(TALK)])];
    out.set(guild.id, all_);
    if (me) out.set(me.id, { id: me.id, type: OverwriteType.Member, allow: ok(MINE) });
    if (!model && guild.roles.cache.get(guild.id)?.permissions?.has?.(P.ViewChannel) === false) x.notes.add('Sur ton serveur, il faut un rôle pour voir les salons : ouvre les nouveaux salons publics au bon rôle.');
    return [...out.values()];
  };
  x.make = async (name, { type = T.GuildText, parent, over, topic } = {}) => {
    const full = parent && guild.channels.cache.filter(ch => ch.parentId === parent).size >= 50; // limite de Discord par catégorie
    const ch = await guild.channels.create({ name: type === T.GuildText ? named(name) : name, type, topic, parent: full ? undefined : parent, permissionOverwrites: over, reason: REASON });
    c.undo.channels.push(ch.id); store.save();
    return ch;
  };
  // La catégorie du bot, créée une seule fois. Elle est privée, chaque salon a ses propres droits.
  let cat;
  x.cat = () => (cat ||= (async () => {
    const old = all.find(ch => ch.type === T.GuildCategory && plain(ch.name) === plain(plan.cat));
    return (old || await x.make(plan.cat, { type: T.GuildCategory, over: x.priv(Object.values(x.roles).flat()) })).id;
  })());
  x.makeRole = async name => {
    if (!can(P.ManageRoles)) run.refus('il me manque la permission « Gérer les rôles »');
    const r = await guild.roles.create({ name, permissions: [], reason: REASON });
    c.undo.roles.push(r.id); store.save();
    return r;
  };
  x.set = (key, value) => {
    const old = structuredClone(g[key]), error = reglages.set(guild, key, value);
    if (error) throw Object.assign(new run.Refus(error));
    (c.undo.before[key] ||= { old }).now = structuredClone(g[key]); store.save();
  };
  x.post = async (key, ch, payload) => {
    const sent = await ch.send(payload);
    c.undo.messages.push([ch.id, sent.id]); c.panneaux[key] = ch.id; store.save();
    return sent;
  };
  // Un rôle qui ne peut pas être mentionné ne prévient personne.
  x.silent = ids => {
    const dumb = can(P.MentionEveryone) ? [] : ids.filter(id => x.role(id) && !x.role(id).mentionable);
    if (dumb.length) x.notes.add(`Je ne peux pas mentionner ${dumb.map(id => `<@&${id}>`).join(', ')} : donne-moi « Mentionner @everyone, @here et tous les rôles ».`);
  };
  return x;
}
const shown = x => plan.parts.filter(p => !p.show || p.show(x));
const todo = x => shown(x).filter(p => !p.look(x).ok);
const mentions = ids => ids.slice(0, 10).map(id => `<@&${id}>`).join(' ');
// Un rôle choisi dans le menu, ou reconnu alors que rien n'était réglé.
const roleChanges = x => plan.roles.filter(r => JSON.stringify(x.roles[r.key]) !== JSON.stringify((x.g[r.field] || []).filter(x.role)) || (!x.roles[r.key].length && r.name));

// Ce qui empêche de commencer.
function blocked(x) {
  const miss = [[P.ViewChannel, 'Voir les salons'], [P.ManageChannels, 'Gérer les salons'], [P.SendMessages, 'Envoyer des messages']].filter(([bit]) => !x.can(bit)).map(([, n]) => `« ${n} »`);
  return miss.length ? `Il me manque ${miss.join(', ')}. Donne-moi ces permissions, puis recommence.` : null;
}

// ---------- Les pages ----------
function page(guild, by, client) {
  const x = context(guild, client), off = new Set(x.c.off), left = todo(x), stop = blocked(x), u = undoable(x.c);
  const lines = shown(x).map(p => { const { ok, text } = p.look(x); return `**${p.label} :** ${text}${!ok && off.has(p.key) ? ' (laissé de côté)' : ''}`; });
  const roles = plan.roles.map(r => `**${r.label} :** ${x.roles[r.key].length ? mentions(x.roles[r.key]) : r.name ? `rôle « ${r.name} » à créer` : r.none}`);
  const n = left.filter(p => !off.has(p.key)).length;
  return kit.fiche({
    title: 'Tout installer', sub: left.length ? plan.intro : 'Tout est déjà en place sur ton serveur.',
    parts: [lines.join('\n'), roles.join('\n'), stop],
    rows: [
      left.length ? kit.menu(`tout:pick:${by}`, 'Choisis ce que j’installe', left.map(p => [p.key, p.label, p.desc]), left.filter(p => !off.has(p.key)).map(p => p.key), { min: 0, max: left.length }) : null,
      ...(left.length ? plan.roles.map(r => kit.roles(`tout:role:${by}:${r.key}`, r.ask, x.roles[r.key], { max: 10 })) : []),
      ...(left.length ? plan.plus?.(x, by) || [] : []),
      kit.buttons(left.length && kit.btn(`tout:go:${by}`, 'Tout installer', !n || stop), u && kit.btn(`tout:undo:${by}`, 'Annuler la dernière installation')),
    ],
    foot: left.length ? 'Rien ne change avant ton clic. Ce qui est déjà réglé reste comme il est.' : `Pour changer un réglage : ${cmd('config')}`,
  });
}
run.def('setupall', {
  cat: 'Réglages', desc: 'Tout installer d’un coup : salons, rôles et réglages', level: 'gerant', alias: ['installer'], hidden: true,
  run: ctx => ctx.say(page(ctx.guild, ctx.user.id, ctx.client)),
});

const why = e => (e instanceof run.Refus ? e.message : globalThis.__glowWhy?.(e) || (e?.code === 50013 ? 'il me manque une permission' : 'Discord a refusé, réessaie dans un instant'));
const busy = new Set(); // serveurs où une installation est en cours
async function install(i, by) {
  const { guild, client } = i, c = conf(guild.id), x0 = context(guild, client), stop = blocked(x0);
  if (stop) run.refus(stop);
  const list = todo(x0).filter(p => !c.off.includes(p.key)), done = [];
  if (!list.length) return i.update(page(guild, by, client));
  if (undoable(c)) c.undo.at = Date.now(); // relancé : on pourra revenir avant la première fois
  else c.undo = { at: Date.now(), channels: [], roles: [], messages: [], before: {} };
  store.save();
  const progress = now => kit.fiche({ title: 'J’installe tout', sub: 'Quelques secondes, le temps que Discord crée tout.', parts: [[...done, now && `**${now} :** en cours`].filter(Boolean).join('\n')] });
  await i.update(progress(list[0].label));
  const x = context(guild, client);
  for (const r of roleChanges(x)) {
    try {
      if (!x.roles[r.key].length && r.name) x.roles[r.key] = [(await x.makeRole(r.name)).id];
      x.set(r.field, x.roles[r.key]);
      done.push(`**${r.label} :** ${mentions(x.roles[r.key]) || r.none}`);
    } catch (e) { if (!(e instanceof run.Refus)) console.error('[setupall]', r.key, e.message); done.push(`**${r.label} :** pas fait, ${why(e)}`); }
  }
  for (const [n, p] of list.entries()) {
    try { done.push(`**${p.label} :** ${await p.run(x)}`); } catch (e) {
      if (!(e instanceof run.Refus)) console.error('[setupall]', p.key, e.message);
      done.push(`**${p.label} :** pas fait, ${why(e)}`);
    }
    if (list[n + 1]) i.editReply(progress(list[n + 1].label)).catch(() => {});
  }
  c.choix = {}; store.save();
  return i.editReply(kit.fiche({
    title: 'C’est installé', parts: [done.join('\n'), x.notes.size ? `**À savoir**\n${[...x.notes].join('\n')}` : null],
    rows: [kit.buttons(plan.fin?.(x, by), kit.btn(`tout:undo:${by}`, 'Tout annuler'))],
    foot: `Tu peux tout annuler pendant une heure. Pour changer un réglage : ${cmd('config')}`,
  }));
}

// ---------- Annuler ----------
function confirm(guild, by) {
  const u = undoable(conf(guild.id));
  if (!u) run.refus('Il n’y a plus rien à annuler.', 'Une installation s’annule pendant une heure.');
  const rooms = u.channels.filter(id => guild.channels.cache.has(id)).length, roles = u.roles.filter(id => guild.roles.cache.has(id)).length;
  const gone = [rooms && kit.plural(rooms, 'salon ou catégorie', 'salons et catégories'), roles && kit.plural(roles, 'rôle')].filter(Boolean).join(' et ');
  return kit.fiche({
    title: 'Tout annuler ?',
    parts: [`${gone ? `Je supprime ${gone} que j’ai créés, avec les messages qu’ils contiennent. ` : ''}Les réglages reviennent comme avant, sauf ceux que tu as changés depuis.\n-# Tes anciens salons et rôles ne sont pas touchés. Une suppression ne se rattrape pas.`],
    rows: [kit.buttons(kit.btn(`tout:oui:${by}`, 'Oui, tout annuler'), kit.btn(`tout:page:${by}`, 'Non, garder'))],
  });
}
async function undo(i, by) {
  const { guild } = i, c = conf(guild.id), u = undoable(c), stuck = [];
  if (!u) run.refus('Il n’y a plus rien à annuler.');
  await i.deferUpdate();
  for (const [ch, id] of u.messages) if (!u.channels.includes(ch)) await guild.channels.cache.get(ch)?.messages?.delete?.(id).catch(() => {});
  const g = reglages.get(guild.id), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const [key, { old, now }] of Object.entries(u.before)) if (same(g[key], now)) reglages.set(guild, key, old);
  plan.undo?.(guild, u);
  for (const id of [...u.channels].reverse()) await guild.channels.cache.get(id)?.delete(REASON).catch(() => stuck.push(`<#${id}>`));
  for (const id of u.roles) await guild.roles.cache.get(id)?.delete(REASON).catch(() => stuck.push(`<@&${id}>`));
  Object.assign(c, { undo: null, panneaux: {} }); store.save();
  return i.editReply(kit.fiche({
    title: 'Tout est annulé', parts: [`Les réglages sont revenus comme avant.${stuck.length ? `\nJe n’ai pas pu supprimer : ${stuck.join(', ')}.` : ''}`],
    rows: [kit.buttons(kit.btn(`tout:page:${by}`, 'Recommencer'))],
  }));
}

run.on('tout', async (i, [act, by, a]) => {
  run.mine(i, by);
  if (!run.allowed(run.C.setupall, { i, client: i.client, guild: i.guild, member: i.member, user: i.user })) run.refus('Tu n’as plus accès aux réglages du bot.');
  const { guild } = i, c = conf(guild.id);
  if (busy.has(guild.id)) run.refus('Une installation est déjà en cours sur ce serveur.');
  if (act === 'go' || act === 'oui') {
    busy.add(guild.id);
    try { return await (act === 'go' ? install(i, by) : undo(i, by)); } finally { busy.delete(guild.id); }
  }
  if (act === 'undo') return i.update(confirm(guild, by));
  if (act === 'pick') c.off = todo(context(guild, i.client)).map(p => p.key).filter(k => !i.values.includes(k));
  else if (act === 'role') c.choix[a] = [...i.values];
  else if (act === 'plus') c.choix[a] = i.values[0];
  store.save();
  return i.update(page(guild, by, i.client));
});

module.exports = { page, context, plain };
