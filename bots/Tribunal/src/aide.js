// /help : les commandes par thème. /noms : changer le nom de chaque commande.
const kit = require('./kit');
const run = require('./run');
const noms = require('./noms');
const botconfig = require('./botconfig');

const cats = () => [...new Set(Object.values(run.C).map(c => c.cat))];
const avatar = client => client.user?.displayAvatarURL?.({ extension: 'png', size: 128 });
function line(c) {
  const args = c.opts.map(o => (o.req ? ` <${o.n}>` : ` [${o.n}]`)).join('');
  return `\`${botconfig.prefix()}${noms.nameOf(c.key)}${args}\` ${c.desc}`;
}
function help(ctx, by, cat = cats()[0]) {
  const list = Object.values(run.C).filter(c => c.cat === cat && run.allowed(c, ctx));
  return kit.fiche({
    title: cat, sub: `${kit.plural(list.length, 'commande')}, avec \`/\` ou \`${botconfig.prefix()}\`.`, side: avatar(ctx.client),
    parts: [list.map(line).join('\n') || 'Aucune commande de ce thème ne t’est ouverte.'],
    rows: [kit.menu(`aide:${by}`, 'Choisis un thème', cats().map(c => [c, c, kit.cut(Object.values(run.C).filter(x => x.cat === c).map(x => noms.nameOf(x.key)).join(', '), 90)]), cat)],
    foot: '`<x>` obligatoire, `[x]` facultatif',
  });
}
const ctxOf = i => ({ i, client: i.client, guild: i.guild, member: i.member, user: i.user });
run.def('help', { cat: 'Le bot', desc: 'Voir les commandes du bot', alias: ['aide'], run: ctx => ctx.say(help(ctx, ctx.user.id)) });
run.on('aide', (i, [by]) => { run.mine(i, by); return i.update(help(ctxOf(i), by, i.values[0])); });

// ---------- Les noms ----------
function names(ctx, by, said, page = 0) {
  const all = Object.values(run.C), pages = Math.ceil(all.length / 25), some = all.slice(page * 25, page * 25 + 25);
  return kit.fiche({
    title: 'Noms des commandes', sub: 'Choisis une commande pour changer son nom. Le nouveau nom marche avec `/` et avec le préfixe, sur tous les serveurs du bot.', side: avatar(ctx.client),
    parts: [all.map(c => { const n = noms.nameOf(c.key); return n === c.key ? `\`/${c.key}\`` : `\`/${n}\` (à la place de \`/${c.key}\`)`; }).join(' · '), said || null],
    rows: [
      kit.menu(`noms:pick:${by}:${page}`, 'Choisis une commande', some.map(c => [c.key, `/${noms.nameOf(c.key)}`, c.desc])),
      pages > 1 ? kit.buttons(Array.from({ length: pages }, (_, n) => kit.btn(`noms:page:${by}:${n}`, `Page ${n + 1}`, n === page))) : null,
    ],
    foot: 'Discord peut mettre quelques minutes à montrer le nouveau nom.',
  });
}
run.def('noms', {
  cat: 'Réglages', desc: 'Changer le nom des commandes du bot', level: 'owner', alias: ['renommer'],
  opts: [{ n: 'commande', t: 'word', d: 'La commande à renommer' }, { n: 'nom', t: 'word', d: 'Son nouveau nom (« reset » pour remettre le nom d’origine)' }],
  async run(ctx) {
    if (!ctx.args.commande) return ctx.say(names(ctx, ctx.user.id));
    const key = noms.keyOf(ctx.args.commande.replace(/^\//, ''));
    if (!key) run.refus('Cette commande n’existe pas.', `La liste : \`${botconfig.prefix()}${noms.nameOf('noms')}\``);
    if (!ctx.args.nom) run.refus('Il manque le nouveau nom.', `Exemple : \`${botconfig.prefix()}${noms.nameOf('noms')} ${noms.nameOf(key)} nouveau-nom\``);
    return ctx.say(kit.note(await rename(ctx.client, key, ctx.args.nom === 'reset' ? '' : ctx.args.nom)));
  },
});
async function rename(client, key, wanted) {
  const before = noms.nameOf(key), error = noms.set(key, wanted);
  if (error) run.refus(error);
  await Promise.resolve(noms.apply(client)).catch(e => run.refus('Le nom est gardé, mais Discord n’a pas encore pris la commande `/`.', globalThis.__glowWhy?.(e)));
  return noms.nameOf(key) === before ? `La commande s’appelle toujours \`/${before}\`.` : `\`/${before}\` s’appelle maintenant \`/${noms.nameOf(key)}\`.`;
}
run.on('noms', async (i, [act, by, a]) => {
  run.mine(i, by);
  if (!run.allowed(run.C.noms, ctxOf(i))) run.refus('Seuls les owners du bot peuvent changer les noms.');
  if (act === 'page') return i.update(names(ctxOf(i), by, null, Number(a)));
  if (act === 'pick') {
    const key = i.values[0];
    return i.showModal(kit.form(`noms:form:${by}:${key}`, `Renommer /${noms.nameOf(key)}`, [{ id: 'v', label: 'Nouveau nom', hint: 'Sans espace, en minuscules. Vide : le nom d’origine revient.', value: noms.nameOf(key), max: 32 }]));
  }
  await i.deferUpdate();
  const said = await rename(i.client, a, i.fields.getTextInputValue('v'));
  return i.editReply(names(ctxOf(i), by, said));
});

module.exports = { help, names };
