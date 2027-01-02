// L'écran de la commande des questions : ajouter, voir, modifier, supprimer, choisir lesquelles sont jouées.
const run = require('./run');
const kit = require('./kit');
const reglages = require('./reglages');
const questions = require('./questions');

const PAGE = 10;
const ctxOf = i => ({ i, client: i.client, guild: i.guild, member: i.member, user: i.user });
function home(guild, by, page = 0, said) {
  const list = questions.list(guild.id), pages = Math.max(1, Math.ceil(list.length / PAGE));
  page = Math.min(Math.max(page, 0), pages - 1);
  const some = list.slice(page * PAGE, (page + 1) * PAGE), source = reglages.FIELDS.source;
  const line = (x, k) => `**${page * PAGE + k + 1}.** ${kit.clean(x.q, 100).replace(/\n/g, ' ')}\n-# Réponse : ${kit.clean(x.r, 80)}`;
  return kit.fiche({
    title: 'Questions du serveur', sub: `${kit.plural(list.length, 'question')} sur ${questions.MAX}.`,
    parts: [some.map(line).join('\n') || '*Aucune question pour l’instant*', said || null],
    rows: [
      kit.menu(`q:src:${by}:${page}`, 'Choisis les questions jouées', source.ch, reglages.get(guild.id).source),
      some.length ? kit.menu(`q:pick:${by}:${page}`, 'Choisis une question', some.map((x, k) => [x.id, `${page * PAGE + k + 1}. ${x.q}`, x.r])) : null,
      kit.buttons(
        kit.btn(`q:add:${by}:${page}`, 'Ajouter', list.length >= questions.MAX),
        pages > 1 && kit.btn(`q:page:${by}:${page - 1}`, 'Précédent', page === 0),
        pages > 1 && kit.btn(`q:page:${by}:${page + 1}`, 'Suivant', page === pages - 1),
      ),
    ],
  });
}
function one(guild, by, id, page) {
  const x = questions.list(guild.id).find(q => q.id === id);
  if (!x) return home(guild, by, page, 'Cette question n’existe plus.');
  const show = (label, v) => `**${label} :** ${v ? kit.clean(v, 200) : '*aucun*'}`;
  return kit.fiche({
    title: 'Question', parts: [[show('Question', x.q), show('Réponse', x.r), show('Autres réponses', x.a.join(' ; ')), show('Indice 1', x.i1), show('Indice 2', x.i2)].join('\n')],
    rows: [kit.buttons(kit.btn(`q:edit:${by}:${page}:${id}`, 'Modifier'), kit.btn(`q:del:${by}:${page}:${id}`, 'Supprimer'), kit.btn(`q:page:${by}:${page}`, 'Retour'))],
  });
}
const form = (by, page, x) => kit.form(`q:form:${by}:${page}:${x?.id || ''}`, x ? 'Modifier la question' : 'Nouvelle question', [
  { id: 'q', label: 'Question', value: x?.q, need: true, max: questions.LIMITS.q },
  { id: 'r', label: 'Réponse', value: x?.r, need: true, max: questions.LIMITS.r },
  { id: 'a', label: 'Autres réponses acceptées', hint: 'Séparées par un point-virgule.', value: x && questions.line(x.a), max: questions.LIMITS.a },
  { id: 'i1', label: 'Indice 1', value: x?.i1, max: questions.LIMITS.i1 },
  { id: 'i2', label: 'Indice 2', value: x?.i2, max: questions.LIMITS.i2 },
]);

run.def('questions', { cat: 'Réglages', desc: 'Ajouter les questions du serveur', level: 'gerant', hidden: true, run: ctx => ctx.say(home(ctx.guild, ctx.user.id)) });
run.on('q', (i, [act, by, p, id]) => {
  run.mine(i, by);
  if (!run.allowed(run.C.questions, ctxOf(i))) run.refus('Seuls les gérants peuvent gérer les questions.');
  const page = Number(p) || 0, gid = i.guild.id;
  if (act === 'src') { reglages.set(i.guild, 'source', i.values[0]); return i.update(home(i.guild, by, page)); }
  if (act === 'page') return i.update(home(i.guild, by, page));
  if (act === 'pick') return i.update(one(i.guild, by, i.values[0], page));
  if (act === 'add') return i.showModal(form(by, page));
  if (act === 'edit') {
    const x = questions.list(gid).find(q => q.id === id);
    return x ? i.showModal(form(by, page, x)) : i.update(home(i.guild, by, page, 'Cette question n’existe plus.'));
  }
  if (act === 'del') { questions.remove(gid, id); return i.update(home(i.guild, by, page, 'Question supprimée.')); }
  const raw = Object.fromEntries(['q', 'r', 'a', 'i1', 'i2'].map(k => [k, i.fields.getTextInputValue(k)]));
  const error = questions.save(gid, raw, id || undefined);
  return i.update(home(i.guild, by, id ? page : Math.floor(Math.max(0, questions.list(gid).length - 1) / PAGE), error || 'Question enregistrée.'));
});

module.exports = { home };
