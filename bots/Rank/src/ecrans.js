// Les écrans du bot. Boutons et menus : rk:<action>:<personne qui a ouvert l'écran>:<suite...>.
const store = require('./store');
const ranks = require('./ranks');
const annonces = require('./annonces');
const ui = require('./ui');

const { btn, buttons, select, screen, plural, when } = ui;
const id = (act, by, ...rest) => ['rk', act, by, ...rest].join(':');
const who = (guild, x) => (guild.roles.cache.has(x) ? `<@&${x}>` : `<@${x}>`);
const nameOf = (guild, x) => guild.roles.cache.get(x)?.name || guild.members.cache.get(x)?.displayName || x;
const photo = m => m.displayAvatarURL?.({ extension: 'png', size: 128 }) || null;
const extra = (c, r) => { const add = ranks.rule(c, r).add; return add.length ? ` avec ${add.slice(0, 2).map(x => `<@&${x}>`).join(', ')}${add.length > 2 ? '…' : ''}` : ''; };
const steps = c => (c.roles.length ? [...c.roles].reverse().map(r => `**${c.roles.indexOf(r) + 1}.** <@&${r}>${extra(c, r)}`).join('\n') : 'Aucun rang pour l’instant.');
// Dans un menu : « Rang 3 sur 12, avec Perm 2 ».
const place = (guild, c, r) => { const add = ranks.rule(c, r).add; return `Rang ${c.roles.indexOf(r) + 1} sur ${c.roles.length}${add.length ? `, avec ${add.map(x => ranks.roleName(guild, x)).join(', ')}` : ''}`; };
// Les rangs, de toutes les catégories, qui permettent de donner un rang de celle-ci.
const givers = (guild, c) => store.get(guild.id).cats.flatMap(x => x.roles.filter(r => ranks.rule(x, r).can.some(y => c.roles.includes(y))));
function access(guild, c) {
  const by = givers(guild, c).filter(r => !c.acc.some(a => a.id === r));
  return [...c.acc.map(a => `${who(guild, a.id)}${a.max ? ` (jusqu’à <@&${a.max}>)` : ''}`), ...by.map(r => `<@&${r}> (certains rangs)`)].join(', ') || 'personne en plus des gérants';
}

// ---------- /rank ----------
function rank({ guild, actor, granted, target, c = null, said = null }) {
  const g = store.get(guild.id), by = actor.id, mine = ranks.catsFor(actor, granted);
  if (!g.cats.length) return ui.note('Il n’y a pas encore de catégorie de rangs. Lance `/setup` : je trouve tes rôles « Perm » et leurs rangs, et je règle tout. Ou crée la première avec `/config`.');
  if (!mine.length) return ui.note(g.cats.some(x => x.roles.length) ? 'Tu n’as accès à aucune catégorie de rangs. Un gérant peut t’en donner avec `/acces ajouter`.' : 'Les catégories n’ont pas encore de rang. Ajoute des rôles avec `/config` ou `/role ajouter`.');
  if (!mine.includes(c)) c = mine.length === 1 ? mine[0] : mine.find(x => x.one && ranks.level(target, x) >= 0) || null;
  // Des catégories liées ne font qu'une ligne : le membre n'a qu'un rang parmi elles.
  const now = g.cats.map(x => [x, ranks.level(target, x)]).filter(([x, n]) => n >= 0 || (mine.includes(x) && !x.one));
  const none = mine.some(x => x.one) && !now.some(([x]) => x.one) ? ['**Rang :** aucun'] : [];
  const blocks = [said, none.concat(now.map(([x, n]) => {
    const t = n >= 0 && g.temp.find(y => y.u === target.id && y.c === x.id && y.to === x.roles[n]);
    return `**${x.name}** : ${n < 0 ? 'aucun rang' : `<@&${x.roles[n]}>`}${t ? `, jusqu’au ${when(t.at, 'f')}` : ''}`;
  })).join('\n')];
  if (mine.length > 1) blocks.push(select(id('cat', by, target.id), 'Choisir une catégorie', mine.map(x => [x.id, x.name, x.desc || plural(x.roles.length, 'rang'), x === c])));
  if (c) {
    const n = ranks.level(target, c), list = ranks.allowed(actor, c, granted), all = ranks.ladder(guild.id, c), at = ranks.spot(target, all);
    const can = k => Boolean(all[k]) && ranks.allowed(actor, all[k].c, granted).includes(all[k].id), locked = at >= 0 && !can(at);
    blocks.push([
      `### ${c.name}${c.desc ? `\n${c.desc}` : ''}`,
      select(id('set', by, target.id, c.id), 'Choisir un rang', list.map(r => [r, ranks.roleName(guild, r), r === c.roles[n] ? 'Son rang actuel' : place(guild, c, r), r === c.roles[n]]).reverse()),
      buttons(btn(id('up', by, target.id, c.id), 'Monter', locked || !can(ranks.step(all, at, c, 'up'))), btn(id('down', by, target.id, c.id), 'Descendre', locked || !can(at - 1)), btn(id('off', by, target.id, c.id), 'Enlever le rang', locked || n < 0)),
    ]);
  }
  return screen({ title: `Rank de ${target.displayName}`, thumb: photo(target), blocks, foot: c ? null : 'Choisis une catégorie pour voir ses rangs' });
}

// ---------- Voir les rangs ----------
function list(guild, by, c = null) {
  const cats = store.get(guild.id).cats;
  if (!cats.length) return ui.note('Il n’y a pas encore de catégorie de rangs.');
  const menu = select(id('list', by), 'Voir une catégorie', [['*', 'Toutes les catégories', null, !c], ...cats.map(x => [x.id, x.name, x.desc || plural(x.roles.length, 'rang'), x === c])]);
  if (c) return screen({ title: c.name, sub: c.desc, blocks: [c.roles.length ? annonces.ladder(guild, c) : 'Aucun rang pour l’instant.', menu] });
  return screen({ title: 'Les rangs du serveur', blocks: [ui.lines(cats.map(x => `### ${x.name}\n${steps(x)}`)), menu] });
}
const move = h => `${when(h.t, 'd')} **${h.c}** : ${h.from === h.to ? `reste ${h.to}` : `${h.from || 'aucun rang'}, puis ${h.to || 'aucun rang'}`}${h.by ? ` par <@${h.by}>` : ', automatique'}${h.r ? `\n-# ${ui.short(h.r, 150)}` : ''}`;
function info(guild, target) {
  const g = store.get(guild.id);
  const rows = g.cats.map(c => [c, ranks.level(target, c)]).filter(([, n]) => n >= 0);
  const hist = g.hist.filter(h => h.u === target.id).slice(-8).reverse();
  return screen({
    title: `Rangs de ${target.displayName}`, thumb: photo(target),
    blocks: [
      rows.map(([c, n]) => {
        const t = g.temp.find(x => x.u === target.id && x.c === c.id);
        return `**${c.name}** : <@&${c.roles[n]}>, rang ${n + 1} sur ${c.roles.length}${t ? `, jusqu’au ${when(t.at, 'f')}` : ''}`;
      }).join('\n') || 'Aucun rang pour l’instant.',
      hist.length ? `### Derniers changements\n${hist.map(move).join('\n')}` : null,
    ],
  });
}
const PER = 10;
function history(guild, by, uid = '0', page = 0) {
  const all = store.get(guild.id).hist.filter(h => uid === '0' || h.u === uid).reverse(), pages = Math.max(1, Math.ceil(all.length / PER));
  const p = Math.max(0, Math.min(page, pages - 1));
  return screen({
    title: 'Historique des rangs', sub: `${uid === '0' ? 'Tout le serveur' : `<@${uid}>`}, ${plural(all.length, 'changement')}`,
    blocks: [
      all.slice(p * PER, p * PER + PER).map(h => (uid === '0' ? `<@${h.u}> ${move(h)}` : move(h))).join('\n') || 'Aucun changement pour l’instant.',
      pages > 1 ? buttons(btn(id('hist', by, uid, p - 1), 'Plus récents', !p), btn(id('hist', by, uid, p + 1), 'Plus anciens', p >= pages - 1)) : null,
    ],
    foot: pages > 1 ? `Page ${p + 1} sur ${pages}` : null,
  });
}

// ---------- /config ----------
const yes = (on, a = 'oui', b = 'non') => (on ? a : b);
function config(guild, by, said = null) {
  const g = store.get(guild.id), ch = x => (x ? `<#${x}>` : 'aucun');
  return screen({
    title: 'Configuration des rangs',
    blocks: [
      said,
      g.cats.length ? ui.lines(g.cats.map(c => `**${c.name}** : ${plural(c.roles.length, 'rang')}, accès : ${access(guild, c)}`), 2200) : 'Commence par créer une catégorie, par exemple « Modération » ou « Animation ». Tu y mettras ensuite ses rôles, du plus bas au plus haut.\nOu clique sur **Tout régler** : je lis tes rôles, je trouve tes « Perm 1 », « Perm 2 » et leurs rangs, et je fais tout.',
      [
        g.cats.length ? select(id('open', by), 'Ouvrir une catégorie', g.cats.map(c => [c.id, c.name, c.desc || plural(c.roles.length, 'rang')])) : null,
        buttons(btn(id('setup', by, 'open'), 'Tout régler'), btn(id('new', by), 'Créer une catégorie'), btn(id('gen', by), 'Réglages'), btn(id('ppl', by), 'Accès généraux')),
      ],
      `**Logs :** ${ch(g.log)}\n**Annonces :** ${ch(g.ann)}\n**Liste du staff :** ${ch(g.board?.ch)}\n**Raison obligatoire :** ${yes(g.reason)}\n**Message privé au membre :** ${yes(g.dm)}`,
    ],
  });
}
function category(guild, by, c, said = null) {
  const cats = store.get(guild.id).cats;
  return screen({
    title: c.name, sub: c.desc,
    blocks: [
      said,
      [`### Rangs, du plus haut au plus bas\n${steps(c)}`, ui.roles(id('roles', by, c.id), 'Choisir les rôles de cette catégorie', c.roles),
        c.roles.length ? select(id('pick', by, c.id), 'Régler un rang : qui il peut ranker, ses rôles, sa place', [...c.roles].reverse().map(r => [r, ranks.roleName(guild, r), place(guild, c, r)])) : null],
      [`### Qui peut utiliser /rank ici\n${ui.short(access(guild, c), 700)}`, ui.people(id('acc', by, c.id), 'Choisir des rôles ou des membres', c.acc.map(a => a.id), guild),
        c.acc.length && c.roles.length ? select(id('lim', by, c.id), 'Limiter quelqu’un à un rang', c.acc.map(a => [a.id, nameOf(guild, a.id), a.max ? `Jusqu’à ${ranks.roleName(guild, a.max)}` : 'Tous les rangs'])) : null],
      [`### Rôles communs\nDonnés avec n’importe quel rang d’ici, par exemple un rôle « Staff ».`, ui.roles(id('base', by, c.id), 'Choisir les rôles communs', c.base),
        select(id('keep', by, c.id), 'Rangs du dessous', [['0', 'Un seul rang à la fois', 'Le nouveau rang remplace l’ancien', !c.keep], ['1', 'Garder les rangs du dessous', 'Le rang 3 donne aussi les rangs 1 et 2', c.keep]]),
        cats.length > 1 ? select(id('one', by, c.id), 'Lien avec les autres catégories', [['0', 'Catégorie à part', 'Un membre peut aussi avoir un rang dans une autre catégorie', !c.one], ['1', 'Liée aux autres catégories liées', 'Un seul rang parmi elles. La première de la liste est la plus haute', c.one]]) : null],
      buttons(btn(id('conf', by), 'Retour'), btn(id('ren', by, c.id), 'Nom et description'), btn(id('cup', by, c.id), 'Monter dans la liste', cats.indexOf(c) < 1), btn(id('del', by, c.id), 'Supprimer')),
    ],
  });
}
// Les réglages d'un rang : sa place, les rangs qu'il peut donner, les rôles ajoutés et enlevés avec lui.
const some = (ids, empty, n = 20) => (ids.length ? `${ids.slice(0, n).map(x => `<@&${x}>`).join(', ')}${ids.length > n ? ` et ${ids.length - n} de plus` : ''}` : empty);
const canMenu = (by, c, role, other, guild) => select(id('can', by, c.id, role, other.id), `Rangs de ${other.name} qu’il peut donner`,
  [...other.roles].reverse().map(r => [r, ranks.roleName(guild, r), `Rang ${other.roles.indexOf(r) + 1} sur ${other.roles.length}`, ranks.rule(c, role).can.includes(r)]), { min: 0, max: 25 });
function rang(guild, by, c, role, said = null) {
  const n = c.roles.indexOf(role), k = ranks.rule(c, role), others = store.get(guild.id).cats.filter(x => x !== c && x.roles.length);
  // Un accès réglé sur le même rôle compte aussi : mieux vaut le dire ici.
  const also = store.get(guild.id).cats.filter(x => x.acc.some(a => a.id === role)).map(x => x.name);
  return screen({
    title: `Rang ${ranks.roleName(guild, role)}`, sub: `Rang ${n + 1} sur ${c.roles.length} de **${c.name}**`,
    blocks: [
      said,
      [`### Les rangs qu’il peut donner\n${some(k.can, 'Aucun : ce rang ne permet pas d’utiliser `/rank`.')}${also.length ? `\n-# Ce rôle a aussi un accès réglé dans ${also.join(', ')}, qui s’ajoute à ce choix.` : ''}`, canMenu(by, c, role, c, guild),
        others.length ? select(id('cans', by, c.id, role), 'Rangs d’une autre catégorie', others.map(x => [x.id, x.name, `${x.roles.filter(r => k.can.includes(r)).length} sur ${plural(x.roles.length, 'rang')}`])) : null],
      ['### Rôles ajoutés avec ce rang\nIls partent quand le membre quitte ce rang.', ui.roles(id('add', by, c.id, role), 'Choisir les rôles à donner', k.add)],
      ['### Rôles enlevés avec ce rang\nPar exemple un rôle « En test ». Ils ne reviennent pas tout seuls.', ui.roles(id('rem', by, c.id, role), 'Choisir les rôles à enlever', k.del)],
      buttons(btn(id('open', by, c.id), 'Retour'), btn(id('rup', by, c.id, role), 'Monter ce rang', n >= c.roles.length - 1), btn(id('rdn', by, c.id, role), 'Descendre ce rang', n < 1)),
    ],
  });
}
function can(guild, by, c, role, other, said = null) {
  return screen({
    title: `${ranks.roleName(guild, role)} : rangs de ${other.name}`,
    blocks: [
      said,
      [`Il peut donner : ${some(other.roles.filter(r => ranks.rule(c, role).can.includes(r)), 'aucun rang de cette catégorie')}.`, canMenu(by, c, role, other, guild)],
      buttons(btn(id('pick', by, c.id, role), 'Retour au rang')),
    ],
  });
}
function limit(guild, by, c, person) {
  const a = c.acc.find(x => x.id === person);
  return screen({
    title: `Limite dans ${c.name}`,
    blocks: [
      `${who(guild, person)} peut donner ${a.max ? `les rangs jusqu’à <@&${a.max}>` : '**tous les rangs** de cette catégorie'}.`,
      select(id('max', by, c.id, person), 'Jusqu’à quel rang ?', [['*', 'Tous les rangs', null, !a.max], ...[...c.roles].reverse().slice(0, 24).map(r => [r, ranks.roleName(guild, r), `Rang ${c.roles.indexOf(r) + 1} sur ${c.roles.length}`, a.max === r])]),
      buttons(btn(id('open', by, c.id), 'Terminé')),
    ],
  });
}
function confirm(guild, by, c) {
  const n = store.get(guild.id).temp.filter(t => t.c === c.id).length;
  return screen({
    title: `Supprimer ${c.name} ?`,
    blocks: [
      `La catégorie et ses accès sont effacés. Les rôles restent sur le serveur, et les membres gardent les leurs.${n ? `\n${n > 1 ? `Les ${n} rangs temporaires en cours ne s’arrêteront` : 'Le rang temporaire en cours ne s’arrêtera'} plus tout seul${n > 1 ? 's' : ''}.` : ''}`,
      buttons(btn(id('open', by, c.id), 'Annuler'), btn(id('delyes', by, c.id), 'Supprimer')),
    ],
  });
}
const OPTIONS = [
  ['dm', 'Prévenir le membre', 'Message privé à chaque changement de rang'],
  ['reason', 'Raison obligatoire', 'Demandée à chaque changement'],
  ['hier', 'Respecter la hiérarchie', 'Impossible de toucher à quelqu’un d’aussi haut que soi'],
];
function general(guild, by, said = null) {
  const g = store.get(guild.id);
  return screen({
    title: 'Réglages',
    blocks: [
      said,
      ['**Options actives**\nSeul le propriétaire du serveur ou un owner du bot peut changer la hiérarchie.', select(id('opts', by), 'Aucune option active', OPTIONS.map(([k, l, d]) => [k, l, d, g[k]]), { min: 0, max: OPTIONS.length })],
      ['**Salon de logs**\nChaque changement de rang, avec son auteur.', ui.channel(id('log', by), 'Choisir un salon', g.log)],
      [`**Salon des annonces**\n${ui.short(g.annText || annonces.DEFAULT, 300)}`, ui.channel(id('ann', by), 'Choisir un salon', g.ann), buttons(btn(id('txt', by), 'Changer le texte'))],
      ['**Liste du staff**\nTous les rangs et leurs membres, tenue à jour toute seule.', ui.channel(id('board', by), 'Choisir un salon', g.board?.ch)],
      buttons(btn(id('conf', by), 'Retour')),
    ],
  });
}
function people(guild, by, said = null) {
  const g = store.get(guild.id);
  return screen({
    title: 'Accès généraux',
    blocks: [
      said,
      ['**Toutes les catégories**\nIls peuvent utiliser `/rank` partout, sans toucher aux réglages.', ui.people(id('all', by), 'Choisir des rôles ou des membres', g.all, guild)],
      ['**Gérants**\nIls règlent aussi les catégories, les rôles et les accès. Seul un administrateur du serveur peut en choisir.', ui.people(id('mng', by), 'Choisir des rôles ou des membres', g.managers, guild)],
      buttons(btn(id('conf', by), 'Retour')),
    ],
    foot: 'Le propriétaire, les administrateurs et les owners du bot ont déjà tous les droits.',
  });
}

module.exports = { OPTIONS, id, who, steps, access, rank, list, info, history, config, category, rang, can, some, limit, confirm, general, people };
