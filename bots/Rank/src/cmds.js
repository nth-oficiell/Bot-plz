// Toutes les commandes du bot : une seule liste sert aux commandes slash, aux commandes préfixe et à l'aide.
// Types d'options : user, users (rôle ou membre), role, cat, rang, duree, page (nombre), channel, text (jusqu'à la fin de la phrase).
const { ChannelType, SlashCommandBuilder } = require('discord.js');
const store = require('./store');
const ranks = require('./ranks');
const reglages = require('./reglages');
const ecrans = require('./ecrans');
const annonces = require('./annonces');
const setup = require('./setup');
const ui = require('./ui');

const CATS = [
  ['rank', 'Donner un rang', 'Changer le rang d’un membre'],
  ['voir', 'Voir les rangs', 'Les rangs, les membres et l’historique'],
  ['config', 'Configuration', 'Catégories, rôles et accès, pour les gérants'],
  ['aide', 'Aide', 'Les commandes du bot'],
];
const MEMBRE = { name: 'membre', type: 'user', desc: 'Le membre', need: true };
const CAT = { name: 'categorie', type: 'cat', desc: 'La catégorie de rangs' };
const RAISON = { name: 'raison', type: 'text', desc: 'La raison, notée dans les logs', max: 300 };
const need = o => ({ ...o, need: true });

const C = {}, ALIASES = {};
const def = (name, o) => {
  C[name] = { name, alias: [], opts: [], ...o };
  for (const a of [name, ...C[name].alias]) ALIASES[a] = name;
};
// Un réglage fait par commande : la liste du staff affichée dans un salon suit.
function done(ctx, error, text) {
  if (error) return ui.note(error);
  annonces.refresh(ctx.guild);
  return ui.note(text);
}

// ---------- Donner un rang ----------
// La catégorie visée : celle donnée, sinon la seule possible. Renvoie { c } ou { error }.
function aim(ctx, target, c, { held = false } = {}) {
  if (c) return { c };
  // Des catégories liées comptent pour une seule : celle de son rang, ou la plus basse s'il n'en a pas.
  const list = ranks.catsFor(ctx.member, ctx.granted).filter(x => !held || ranks.level(target, x) >= 0).filter((x, n, all) => !x.one || all.findLastIndex(y => y.one) === n);
  if (list.length === 1) return { c: list[0] };
  if (!list.length) return { error: held && ranks.catsFor(ctx.member, ctx.granted).length ? `<@${target.id}> n’a pas de rang que tu peux gérer.` : 'Tu n’as accès à aucune catégorie de rangs.' };
  return { error: `Précise la catégorie : ${list.map(x => `\`${x.name}\``).join(', ')}.` };
}
const act = (ctx, target, c, to, o) => ranks.change({ guild: ctx.guild, actor: ctx.member, granted: ctx.granted, targetId: target.id, c, to, reason: o.raison, ms: o.duree });

def('rank', {
  cat: 'rank', alias: ['r', 'setrank'], desc: 'Choisir le rang d’un membre : la catégorie, puis le rang',
  opts: [MEMBRE, CAT, { name: 'rang', type: 'rang', desc: 'Le rang à donner' }, { name: 'duree', type: 'duree', desc: 'Rang temporaire : 2h, 7j, 1mois' }, RAISON],
  async run(ctx, o) {
    const c = o.categorie || (o.rang && ranks.catOfRole(ctx.guild.id, o.rang));
    if (!o.rang && o.duree) return ui.note('Pour un rang temporaire, donne aussi le rang.');
    if (!o.rang) { ctx.keep?.(o.membre.id, o.raison); return ecrans.rank({ ...ctx, actor: ctx.member, target: o.membre, c }); }
    return ui.note((await act(ctx, o.membre, c, o.rang, o)).text);
  },
});
def('rankup', {
  cat: 'rank', alias: ['up', 'monter', 'promote'], desc: 'Monter un membre d’un rang', opts: [MEMBRE, CAT, RAISON],
  async run(ctx, o) { const a = aim(ctx, o.membre, o.categorie); return ui.note(a.error || (await act(ctx, o.membre, a.c, 'up', o)).text); },
});
def('derank', {
  cat: 'rank', alias: ['down', 'descendre', 'demote'], desc: 'Descendre un membre d’un rang', opts: [MEMBRE, CAT, RAISON],
  async run(ctx, o) { const a = aim(ctx, o.membre, o.categorie, { held: true }); return ui.note(a.error || (await act(ctx, o.membre, a.c, 'down', o)).text); },
});
def('unrank', {
  cat: 'rank', alias: ['removerank', 'enlever'], desc: 'Enlever le rang d’un membre, dans une catégorie ou dans toutes', opts: [MEMBRE, CAT, RAISON],
  async run(ctx, o) {
    const mine = ranks.catsFor(ctx.member, ctx.granted), list = o.categorie ? [o.categorie] : mine.filter(c => ranks.level(o.membre, c) >= 0);
    if (!list.length) return ui.note(mine.length ? `<@${o.membre.id}> n’a pas de rang que tu peux gérer.` : 'Tu n’as accès à aucune catégorie de rangs.');
    const out = [];
    for (const c of list) out.push((await act(ctx, o.membre, c, null, o)).text);
    return ui.note([...new Set(out)].join('\n'));
  },
});

// ---------- Voir ----------
const members = g => g.members.fetch().catch(() => {});
def('ranks', {
  cat: 'voir', alias: ['liste', 'staff'], desc: 'Les catégories, leurs rangs et qui les a', opts: [CAT],
  async run(ctx, o) { if (o.categorie) await members(ctx.guild); return ecrans.list(ctx.guild, ctx.member.id, o.categorie); },
});
def('rankinfo', {
  cat: 'voir', alias: ['info', 'monrank'], desc: 'Les rangs d’un membre et ses derniers changements', opts: [{ ...MEMBRE, need: false, desc: 'Le membre (toi par défaut)' }],
  run: (ctx, o) => ecrans.info(ctx.guild, o.membre || ctx.member),
});
def('historique', {
  cat: 'voir', alias: ['history', 'hist'], desc: 'Tous les changements de rang, pour ceux qui peuvent en donner', opts: [{ ...MEMBRE, need: false, desc: 'Seulement ce membre' }],
  run: (ctx, o) => (sees(ctx) ? ecrans.history(ctx.guild, ctx.member.id, o.membre?.id) : ui.note('L’historique est réservé à ceux qui peuvent donner un rang.')),
});
const sees = ctx => ctx.granted || ranks.manager(ctx.member) || ranks.catsFor(ctx.member).length > 0;

// ---------- Configuration ----------
def('setup', {
  cat: 'config', alias: ['setupall', 'toutregler', 'auto'], staff: true, desc: 'Tout régler : je trouve tes rôles Perm et leurs rangs, puis je règle le bot',
  run: ctx => setup.open(ctx),
});
def('config', {
  cat: 'config', alias: ['panel'], staff: true, desc: 'Le panneau de réglages : catégories, rôles, accès, logs', opts: [CAT],
  run: (ctx, o) => (o.categorie ? ecrans.category(ctx.guild, ctx.member.id, o.categorie) : ecrans.config(ctx.guild, ctx.member.id)),
});
const NOM = { name: 'nom', type: 'text', desc: 'Le nom', need: true, max: reglages.NAME };
def('categorie', {
  cat: 'config', alias: ['category', 'cat'], staff: true, desc: 'Créer, renommer, ranger ou supprimer une catégorie de rangs',
  subs: {
    creer: { alias: ['create', 'add', 'ajouter'], desc: 'Créer une catégorie', opts: [NOM], run(ctx, o) { const r = reglages.create(ctx.guild.id, o.nom); return r.error ? ui.note(r.error) : ecrans.category(ctx.guild, ctx.member.id, r.c, `La catégorie **${r.c.name}** est créée. Choisis ses rôles ci-dessous.`); } },
    renommer: { alias: ['rename'], desc: 'Changer le nom d’une catégorie', opts: [need(CAT), NOM], run(ctx, o) { const old = o.categorie.name; return done(ctx, reglages.rename(ctx.guild.id, o.categorie, o.nom), `**${old}** s’appelle maintenant **${o.categorie.name}**.`); } },
    description: { alias: ['desc'], desc: 'Changer la description d’une catégorie', opts: [need(CAT), { name: 'texte', type: 'text', desc: 'Vide : aucune description', max: 200 }], run(ctx, o) { return done(ctx, reglages.describe(o.categorie, o.texte), `Description de **${o.categorie.name}** ${o.categorie.desc ? 'changée' : 'enlevée'}.`); } },
    place: { alias: ['deplacer', 'move'], desc: 'Changer la place d’une catégorie dans la liste', opts: [need(CAT), { name: 'numero', type: 'page', desc: '1 = en premier', need: true }], run(ctx, o) { return done(ctx, reglages.move(ctx.guild.id, o.categorie, o.numero - 1), `**${o.categorie.name}** est maintenant en place ${store.get(ctx.guild.id).cats.indexOf(o.categorie) + 1}.`); } },
    supprimer: { alias: ['delete', 'del', 'remove'], desc: 'Supprimer une catégorie (les rôles restent sur le serveur)', opts: [need(CAT)], run: (ctx, o) => ecrans.confirm(ctx.guild, ctx.member.id, o.categorie) },
  },
});
const ROLE = { name: 'role', type: 'role', desc: 'Le rôle', need: true };
def('role', {
  cat: 'config', alias: ['roles'], staff: true, desc: 'Ajouter, enlever ou déplacer les rôles d’une catégorie',
  subs: {
    ajouter: { alias: ['add'], desc: 'Ajouter un rôle comme rang', opts: [need(CAT), ROLE, { name: 'place', type: 'page', desc: '1 = le plus bas (par défaut : comme sur le serveur)' }], run(ctx, o) { return done(ctx, reglages.addRole(ctx.guild, ctx.member, o.categorie, o.role, o.place), `<@&${o.role}> est le rang ${o.categorie.roles.indexOf(o.role) + 1} de **${o.categorie.name}**.${powerful(ctx.guild, o.role)}`); } },
    retirer: { alias: ['remove', 'del', 'enlever'], desc: 'Enlever un rôle d’une catégorie', opts: [need(CAT), ROLE], run: (ctx, o) => done(ctx, reglages.dropRole(ctx.guild.id, o.categorie, o.role), `<@&${o.role}> n’est plus un rang de **${o.categorie.name}**. Les membres qui l’ont le gardent.`) },
    place: { alias: ['deplacer', 'move'], desc: 'Changer la place d’un rang', opts: [need(CAT), ROLE, { name: 'numero', type: 'page', desc: '1 = le plus bas', need: true }], run(ctx, o) { return done(ctx, reglages.moveRole(o.categorie, o.role, o.numero - 1), `### ${o.categorie.name}\n${ecrans.steps(o.categorie)}`); } },
    commun: { alias: ['base'], desc: 'Ajouter ou enlever un rôle donné avec tous les rangs', opts: [need(CAT), ROLE], run(ctx, o) { const c = o.categorie, on = !c.base.includes(o.role), [bad] = reglages.setBase(ctx.guild, ctx.member, c, on ? [...c.base, o.role] : c.base.filter(x => x !== o.role)); return done(ctx, bad, on ? `<@&${o.role}> est maintenant donné avec tous les rangs de **${c.name}**.${powerful(ctx.guild, o.role)}` : `<@&${o.role}> n’est plus donné avec les rangs de **${c.name}**.`); } },
  },
});
const RANG = { name: 'rang', type: 'rang', desc: 'Le rang à régler', need: true };
// Ajoute le rôle s'il n'y est pas, l'enlève sinon.
const flip = (list, id) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
function extra(ctx, o, kind) {
  const c = ranks.catOfRole(ctx.guild.id, o.rang), old = ranks.rule(c, o.rang)[kind], on = !old.includes(o.role);
  const [bad] = reglages.setExtra(ctx.guild, ctx.member, c, o.rang, kind, flip(old, o.role));
  const what = kind === 'add' ? 'donné' : 'enlevé';
  return done(ctx, bad, on ? `<@&${o.role}> sera ${what} avec le rang <@&${o.rang}>.\n-# Pour les prochains changements de rang. Pour un membre déjà rangé, refais \`/rank\`.${kind === 'add' ? powerful(ctx.guild, o.role) : ''}` : `<@&${o.role}> n’est plus ${what} avec le rang <@&${o.rang}>.`);
}
def('rang', {
  cat: 'config', alias: ['rangs'], staff: true, desc: 'Régler un rang : ceux qu’il peut donner, les rôles ajoutés et enlevés',
  subs: {
    regler: { alias: ['config', 'voir'], desc: 'Ouvrir tous les réglages d’un rang', opts: [RANG], run: (ctx, o) => ecrans.rang(ctx.guild, ctx.member.id, ranks.catOfRole(ctx.guild.id, o.rang), o.rang) },
    peut: {
      alias: ['can', 'perm'], desc: 'Choisir quel rang peut donner quel rang (refaire pour enlever)', opts: [RANG, { name: 'cible', type: 'rang', desc: 'Le rang qu’il peut donner', need: true }],
      run(ctx, o) {
        const c = ranks.catOfRole(ctx.guild.id, o.rang), to = ranks.catOfRole(ctx.guild.id, o.cible), old = ranks.rule(c, o.rang).can;
        const [bad] = reglages.setCan(ctx.guild, ctx.member, c, o.rang, to, flip(old, o.cible));
        return done(ctx, bad, `<@&${o.rang}> ${old.includes(o.cible) ? 'ne peut plus' : 'peut maintenant'} donner <@&${o.cible}>.\n**Il peut donner :** ${ecrans.some(ranks.rule(c, o.rang).can, 'aucun rang')}`);
      },
    },
    ajoute: { alias: ['ajouter', 'add', 'donne'], desc: 'Un rôle donné avec ce rang (refaire pour enlever)', opts: [RANG, ROLE], run: (ctx, o) => extra(ctx, o, 'add') },
    enleve: { alias: ['enlever', 'remove', 'retire'], desc: 'Un rôle enlevé avec ce rang (refaire pour annuler)', opts: [RANG, ROLE], run: (ctx, o) => extra(ctx, o, 'del') },
  },
});
const QUI = { name: 'qui', type: 'users', desc: 'Un rôle ou un membre', need: true };
def('acces', {
  cat: 'config', alias: ['access', 'perm', 'perms'], staff: true, desc: 'Choisir qui peut utiliser /rank, et dans quelle catégorie',
  subs: {
    ajouter: {
      alias: ['add'], desc: 'Donner accès à une catégorie, ou à toutes', opts: [QUI, CAT, { name: 'jusqua', type: 'rang', desc: 'Le rang le plus haut qu’il peut donner' }],
      run(ctx, o) {
        const c = o.categorie || (o.jusqua && ranks.catOfRole(ctx.guild.id, o.jusqua)), who = ecrans.who(ctx.guild, o.qui);
        if (c) return done(ctx, reglages.grant(ctx.guild, c, o.qui, o.jusqua || null), `${who} peut maintenant utiliser \`/rank\` dans **${c.name}**${o.jusqua ? `, jusqu’à <@&${o.jusqua}>` : ''}.`);
        if (o.qui === ctx.guild.id) return ui.note('Tout le monde ne peut pas avoir cet accès : choisis un rôle ou un membre.');
        reglages.setPeople(ctx.guild, 'all', [...store.get(ctx.guild.id).all, o.qui]);
        return ui.note(`${who} peut maintenant utiliser \`/rank\` dans **toutes les catégories**.`);
      },
    },
    retirer: {
      alias: ['remove', 'del', 'enlever'], desc: 'Enlever l’accès à une catégorie, ou tous les accès', opts: [QUI, CAT],
      run(ctx, o) {
        const g = store.get(ctx.guild.id), who = ecrans.who(ctx.guild, o.qui);
        if (o.categorie) return done(ctx, reglages.revoke(o.categorie, o.qui), `${who} n’a plus accès à **${o.categorie.name}**.${g.all.includes(o.qui) ? ' Attention : son accès à toutes les catégories reste actif.' : ''}`);
        const had = g.all.includes(o.qui) || g.cats.some(c => c.acc.some(a => a.id === o.qui));
        for (const c of g.cats) reglages.revoke(c, o.qui);
        reglages.setPeople(ctx.guild, 'all', g.all.filter(x => x !== o.qui));
        return ui.note(had ? `${who} n’a plus aucun accès à \`/rank\`.` : 'Cet accès n’existe pas.');
      },
    },
    liste: {
      alias: ['list'], desc: 'Voir tous les accès',
      run(ctx) {
        const g = store.get(ctx.guild.id), all = k => g[k].map(x => ecrans.who(ctx.guild, x)).join(', ') || 'personne';
        return ui.screen({ title: 'Accès à /rank', blocks: [`**Gérants :** ${all('managers')}\n**Toutes les catégories :** ${all('all')}`, ui.lines(g.cats.map(c => `**${c.name}** : ${ecrans.access(ctx.guild, c)}`))], foot: 'Le propriétaire, les administrateurs et les owners du bot ont déjà tous les droits.' });
      },
    },
  },
});
def('gerant', {
  cat: 'config', alias: ['manager'], admin: true, desc: 'Ajouter ou enlever quelqu’un qui peut régler le bot', opts: [QUI],
  run(ctx, o) {
    if (o.qui === ctx.guild.id) return ui.note('Choisis un rôle ou un membre, pas tout le monde.');
    const list = store.get(ctx.guild.id).managers, on = !list.includes(o.qui);
    reglages.setPeople(ctx.guild, 'managers', on ? [...list, o.qui] : list.filter(x => x !== o.qui));
    return ui.note(`${ecrans.who(ctx.guild, o.qui)} ${on ? 'peut maintenant régler les catégories, les rôles et les accès' : 'n’est plus gérant des rangs'}.`);
  },
});
def('affiche', {
  cat: 'config', alias: ['board'], staff: true, desc: 'Envoyer la liste du staff dans un salon, tenue à jour toute seule', opts: [{ name: 'salon', type: 'channel', desc: 'Le salon (celui-ci par défaut)' }],
  async run(ctx, o) {
    const ch = o.salon || ctx.channel;
    try { await annonces.post(ctx.guild, ch); } catch (e) { return ui.note(globalThis.__glowWhy?.(e) || `Je ne peux pas écrire dans <#${ch.id}>.`); }
    return ui.note(`La liste du staff est dans <#${ch.id}>. Elle se met à jour à chaque changement.`);
  },
});
const POWER = [['Administrator', 'Administrateur'], ['ManageGuild', 'Gérer le serveur'], ['ManageRoles', 'Gérer les rôles'], ['BanMembers', 'Bannir des membres']];
// Un rôle puissant donné par une simple commande : mieux vaut le savoir.
function powerful(guild, id) {
  const p = POWER.find(([k]) => guild.roles.cache.get(id)?.permissions?.has?.(k));
  return p ? `\n-# Ce rôle a la permission « ${p[1]} » : vérifie bien qui a accès à cette catégorie.` : '';
}

// ---------- Aide ----------
const usage = (c, p) => {
  const words = o => (o || []).map(x => (x.need ? `<${x.name}>` : `[${x.name}]`)).join(' ');
  return c.subs ? Object.entries(c.subs).map(([s, d]) => `\`${`${p}${c.name} ${s} ${words(d.opts)}`.trim()}\`\n${d.desc}`).join('\n') : `\`${`${p}${c.name} ${words(c.opts)}`.trim()}\`\n${c.desc}`;
};
function help(by, prefix, page = 'rank') {
  const [key, title, about] = CATS.find(([k]) => k === page) || CATS[0];
  return ui.screen({
    title: `Aide : ${title}`, sub: about,
    blocks: [
      ...Object.values(C).filter(c => c.cat === key).map(c => `${usage(c, prefix)}${c.alias.length ? `\n-# Aussi : ${c.alias.map(a => `${prefix}${a}`).join(', ')}` : ''}`),
      ui.select(ecrans.id('help', by), 'Autres commandes', CATS.map(([k, l, d]) => [k, l, d, k === key])),
    ],
    foot: `Les mêmes commandes marchent avec / et avec ${prefix}`,
  });
}
def('help', { cat: 'aide', alias: ['aide', 'h'], desc: 'Toutes les commandes du bot', run: ctx => help(ctx.member.id, ctx.prefix) });

// ---------- Commandes slash ----------
function slashData(c) {
  const b = new SlashCommandBuilder().setName(c.name).setDescription(c.desc.slice(0, 100));
  const add = (to, opts) => {
    for (const o of opts || []) {
      const x = y => y.setName(o.name).setDescription(o.desc).setRequired(Boolean(o.need));
      if (o.type === 'user') to.addUserOption(x);
      else if (o.type === 'users') to.addMentionableOption(x);
      else if (o.type === 'role') to.addRoleOption(x);
      else if (o.type === 'page') to.addIntegerOption(y => x(y).setMinValue(1).setMaxValue(25));
      else if (o.type === 'channel') to.addChannelOption(y => x(y).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement));
      else if (o.type === 'cat' || o.type === 'rang') to.addStringOption(y => x(y).setAutocomplete(true));
      else to.addStringOption(y => (o.max ? x(y).setMaxLength(o.max) : x(y)));
    }
    return to;
  };
  if (!c.subs) return add(b, c.opts);
  for (const [s, d] of Object.entries(c.subs)) b.addSubcommand(y => add(y.setName(s).setDescription(d.desc), d.opts));
  return b;
}

module.exports = { C, CATS, ALIASES, slashData, usage, help, sees };
