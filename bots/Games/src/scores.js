// Classement, fiche d'un joueur, points donnés ou retirés, remise à zéro et rôles de palier.
const run = require('./run');
const kit = require('./kit');
const reglages = require('./reglages');
const points = require('./points');
const partie = require('./partie');
const image = require('./image');

const PERIODS = [['total', 'Total'], ['semaine', 'Semaine'], ['mois', 'Mois']];
const label = p => ({ total: 'Depuis le début', semaine: 'Cette semaine', mois: 'Ce mois-ci' })[p];
const pts = n => `${kit.nf(n)} ${n > 1 ? 'pts' : 'pt'}`;
const ctxOf = i => ({ i, client: i.client, guild: i.guild, member: i.member, user: i.user });
const now = () => partie.horloge.now();
const guard = (key, i, why) => { if (!run.allowed(run.C[key], ctxOf(i))) run.refus(why); };

// ---------- Le classement ----------
async function ranking(guild, by, period, page = 0) {
  const all = points.board(guild.id, period, now()), pages = Math.max(1, Math.ceil(all.length / 10));
  page = Math.min(Math.max(page, 0), pages - 1);
  const some = all.slice(page * 10, page * 10 + 10), unknown = some.map(x => x[0]).filter(id => !guild.members.cache.has(id));
  if (unknown.length) await guild.members.fetch({ user: unknown, time: 2000 }).catch(() => null);
  const rows = some.map(([id, n], k) => {
    const m = guild.members.cache.get(id);
    return { rank: page * 10 + k + 1, name: m?.displayName || 'Ancien membre', points: pts(n), avatar: m?.displayAvatarURL?.({ extension: 'png', size: 64, forceStatic: true }) };
  });
  const data = await image.ranking({ guild, title: guild.name, sub: `Classement : ${label(period).toLowerCase()}, page ${page + 1} sur ${pages}`, rows, nom: partie.text(guild, 'nom') });
  return kit.fiche({
    parts: [{ images: ['attachment://classement.png'] }],
    files: [{ name: 'classement.png', data }],
    rows: [
      kit.menu(`top:p:${by}`, 'Choisis la période', PERIODS, period),
      pages > 1 ? kit.buttons(kit.btn(`top:go:${by}:${period}:${page - 1}`, 'Précédent', page === 0), kit.btn(`top:go:${by}:${period}:${page + 1}`, 'Suivant', page === pages - 1)) : null,
    ],
  });
}
run.def('classement', {
  cat: 'Jouer', desc: 'Voir le classement des joueurs', alias: ['top'], defer: true,
  opts: [{ n: 'periode', t: 'choice', d: 'Semaine, mois ou total', ch: PERIODS }],
  run: async ctx => ctx.say(await ranking(ctx.guild, ctx.user.id, ctx.args.periode || 'total')),
});
run.on('top', async (i, [act, by, period, page]) => {
  run.mine(i, by);
  await i.deferUpdate();
  return i.editReply(await ranking(i.guild, by, act === 'p' ? i.values[0] : period, act === 'p' ? 0 : Number(page)));
});

// ---------- La fiche d'un joueur ----------
run.def('points', {
  cat: 'Jouer', desc: 'Voir les points d’un membre', alias: ['stats'],
  opts: [{ n: 'membre', t: 'user', d: 'Le membre (toi par défaut)' }],
  async run(ctx) {
    const id = ctx.args.membre || ctx.user.id, gid = ctx.guild.id, g = reglages.get(gid);
    const member = id === ctx.user.id ? ctx.member : await ctx.guild.members.fetch(id).catch(() => null);
    const e = points.of(gid, id), line = p => {
      const n = points.board(gid, p, now()).find(x => x[0] === id)?.[1] || 0, r = points.rank(gid, id, p, now());
      return `**${label(p)} :** ${pts(n)}${r ? ` (n° ${r})` : ''}`;
    };
    const bonus = !partie.word(g) || !g.bonus ? null : `**Bonus de statut :** ${partie.status(ctx.guild, member) ? 'actif' : 'pas actif'}`;
    return ctx.say(kit.fiche({
      title: 'Points', sub: `<@${id}>`, side: member?.displayAvatarURL?.({ extension: 'png', size: 128 }),
      parts: [
        PERIODS.map(([p]) => line(p)).join('\n'),
        [`**Parties gagnées :** ${kit.nf(e.w)}`, `**Meilleur temps :** ${e.best == null ? 'aucun' : `${(e.best / 1000).toFixed(2).replace('.', ',')} s`}`, bonus].filter(Boolean).join('\n'),
      ],
    }));
  },
});

// ---------- Donner, retirer, remettre à zéro ----------
const opts = [{ n: 'membre', t: 'user', d: 'Le membre', req: true }, { n: 'points', t: 'int', d: 'Combien de points', req: true, min: 1, max: 100000 }];
async function change(ctx, sign) {
  const { membre: id, points: n } = ctx.args, g = reglages.get(ctx.guild.id);
  const e = points.add(ctx.guild.id, id, sign * n, now(), { reset: g.remise });
  await partie.reward(ctx.guild, id, e.t, sign < 0);
  return ctx.say(kit.note(`${pts(n)} ${sign > 0 ? 'donnés à' : 'retirés à'} <@${id}>. Total : ${pts(e.t)}.`));
}
run.def('donnerpoints', { cat: 'Points', desc: 'Donner des points à un membre', level: 'gerant', opts, run: ctx => change(ctx, 1) });
run.def('retirerpoints', { cat: 'Points', desc: 'Retirer des points à un membre', level: 'gerant', opts, run: ctx => change(ctx, -1) });
run.def('zero', {
  cat: 'Points', desc: 'Remettre tous les points à zéro', level: 'gerant', alias: ['reset'], hidden: true,
  run: ctx => ctx.say(kit.fiche({
    title: 'Remise à zéro', sub: 'Tous les points, les parties gagnées et les meilleurs temps du serveur seront effacés. C’est définitif.',
    rows: [kit.buttons(kit.btn(`zero:oui:${ctx.user.id}`, 'Tout effacer'), kit.btn(`zero:non:${ctx.user.id}`, 'Annuler'))],
  })),
});
run.on('zero', (i, [act, by]) => {
  run.mine(i, by);
  guard('zero', i, 'Seuls les gérants peuvent remettre les points à zéro.');
  if (act !== 'oui') return i.update(kit.note('Rien n’a été effacé.'));
  points.clear(i.guild.id);
  return i.update(kit.note('Tous les points sont remis à zéro.'));
});

// ---------- Les paliers ----------
const MAX_TIERS = 15;
function tiers(guild, by, said) {
  const list = points.get(guild.id).paliers;
  return kit.fiche({
    title: 'Rôles de palier', sub: 'Un rôle donné quand un membre atteint un nombre de points au total.',
    parts: [list.map(t => `<@&${t.role}> à partir de ${pts(t.pts)}${partie.giveable(guild.roles.cache.get(t.role)) ? '' : '\n-# Je ne peux pas le donner.'}`).join('\n') || '*Aucun palier*', said || null],
    rows: [
      kit.roles(`pal:add:${by}`, 'Choisis un rôle à ajouter'),
      list.length ? kit.menu(`pal:del:${by}`, 'Choisis un palier à enlever', list.map(t => [t.role, guild.roles.cache.get(t.role)?.name || 'Rôle supprimé', pts(t.pts)])) : null,
    ],
  });
}
run.def('paliers', { cat: 'Points', desc: 'Régler les rôles gagnés avec les points', level: 'gerant', hidden: true, run: ctx => ctx.say(tiers(ctx.guild, ctx.user.id)) });
run.on('pal', (i, [act, by, role]) => {
  run.mine(i, by);
  guard('paliers', i, 'Seuls les gérants peuvent régler les paliers.');
  const data = points.get(i.guild.id);
  if (act === 'del') {
    data.paliers = data.paliers.filter(t => t.role !== i.values[0]); points.save();
    return i.update(tiers(i.guild, by));
  }
  if (act === 'add') {
    const id = i.values[0];
    if (!id) return i.update(tiers(i.guild, by));
    return i.showModal(kit.form(`pal:form:${by}:${id}`, 'Nouveau palier', [{ id: 'v', label: 'À partir de combien de points ?', need: true, max: 7 }]));
  }
  const n = Number(i.fields.getTextInputValue('v').replace(/\s/g, ''));
  if (!Number.isInteger(n) || n < 1) return i.update(tiers(i.guild, by, 'Écris un nombre entier, au moins 1.'));
  if (!data.paliers.some(t => t.role === role) && data.paliers.length >= MAX_TIERS) return i.update(tiers(i.guild, by, `${MAX_TIERS} paliers au maximum.`));
  data.paliers = [...data.paliers.filter(t => t.role !== role), { role, pts: n }].sort((a, b) => a.pts - b.pts);
  points.save();
  return i.update(tiers(i.guild, by, partie.giveable(i.guild.roles.cache.get(role)) ? null : 'Je ne peux pas donner ce rôle : place mon rôle au-dessus.'));
});
