// Toutes les commandes. Chacune a son fichier de 2 lignes dans commands/.
const run = require('./run');
const kit = require('./kit');
const noms = require('./noms');
const reglages = require('./reglages');
const jeux = require('./jeux');
const partie = require('./partie');
const points = require('./points');
const questions = require('./questions');
const botconfig = require('./botconfig');
const { rank } = require('./acces');

const cmd = key => `\`${botconfig.prefix()}${noms.nameOf(key)}\``;
const choices = [...Object.entries(jeux.GAMES).map(([id, x]) => [id, x.name]), ['perso', 'Question du serveur']];
const launched = new Map(); // salon -> dernière partie lancée par un membre hors équipe

run.def('jouer', {
  cat: 'Jouer', desc: 'Lancer une partie tout de suite', alias: ['play'], hidden: true, defer: true,
  opts: [{ n: 'jeu', t: 'choice', d: 'Le jeu voulu', ch: choices }],
  async run(ctx) {
    const g = reglages.get(ctx.guild.id), staff = rank(ctx) >= 1 || ctx.client.commandGranted?.(ctx.i || ctx.message, 'jouer') === true;
    if (!staff) {
      if (!g.ouvert) run.refus('Seule l’équipe peut lancer une partie.', 'Les parties arrivent toutes seules.');
      const left = (launched.get(ctx.channel.id) || 0) + g.delaiJouer * 1000 - partie.horloge.now();
      if (left > 0) run.refus(`Attends encore ${kit.span(left / 1000)} avant de relancer une partie.`);
    }
    if (ctx.args.jeu === 'perso' && !questions.list(ctx.guild.id).length) run.refus('Le serveur n’a pas encore de question.', `Pour en ajouter : ${cmd('questions')}`);
    const error = await partie.start(ctx.channel, ctx.args.jeu);
    if (error) run.refus(error);
    if (!staff) launched.set(ctx.channel.id, partie.horloge.now());
    if (ctx.i) await ctx.say(kit.note('C’est parti.'));
  },
});
run.def('stop', {
  cat: 'Jouer', desc: 'Arrêter la partie du salon', level: 'equipe', hidden: true, defer: true,
  async run(ctx) {
    if (!await partie.stop(ctx.channel)) run.refus('Aucune partie en cours dans ce salon.');
    if (ctx.i) await ctx.say(kit.note('Partie arrêtée.'));
  },
});

require('./scores');

run.def('bonus', {
  cat: 'Jouer', desc: 'Voir si ton statut donne un bonus',
  run(ctx) {
    const g = reglages.get(ctx.guild.id), mot = kit.clean(partie.word(g), 30);
    if (!mot || !g.bonus) return ctx.say(kit.note('Il n’y a pas de bonus de statut sur ce serveur.'));
    if (!partie.hasPresence(ctx.client)) return ctx.say(kit.note('Le bonus de statut ne marche pas pour le moment : le bot ne voit pas les statuts.'));
    if (partie.status(ctx.guild, ctx.member)) return ctx.say(kit.note(`Ton statut compte : +${kit.plural(g.bonus, 'pt')} à chaque bonne réponse.`));
    return ctx.say(kit.note(`Mets **/${mot}** dans ton statut personnalisé pour gagner +${kit.plural(g.bonus, 'pt')} à chaque bonne réponse.`, 'Le statut ne se voit pas si tu es en mode invisible.'));
  },
});

// ---------- L'état ----------
function state(guild, client) {
  const g = reglages.get(guild.id), now = partie.horloge.now();
  const rooms = g.salons.map(cid => {
    const channel = guild.channels.cache.get(cid);
    if (!channel) return `<#${cid}> : salon supprimé`;
    const p = partie.parties.get(cid), r = partie.rythme.get(cid), lack = partie.missing(channel), said = partie.soucis.get(cid);
    const when = p ? 'partie en cours' : !g.on ? 'parties automatiques coupées' : lack.length ? `il me manque : ${lack.join(', ')}` : !r?.next || r.next <= now
      ? (g.messages && !((r?.msgs || 0) >= g.messages) ? `en attente de messages (${r?.msgs || 0}/${g.messages})` : 'bientôt') : `prochaine partie ${kit.stamp(r.next, 'R')}`;
    return `<#${cid}> : ${when}${said ? `\n-# ${said}` : ''}`;
  });
  const miss = [];
  if (!g.salons.length) miss.push('Choisis au moins un salon pour les parties.');
  if (!jeux.enabled(g, questions.list(guild.id)).length) miss.push('Aucun jeu n’est activé, ou le serveur n’a pas encore de question.');
  if (partie.silent(g, now)) miss.push('Heures de silence : aucune partie automatique pour le moment.');
  if (partie.word(g) && !partie.hasPresence(client)) miss.push('Le bot ne voit pas les statuts : pas de bonus de statut. Active « Presence Intent » dans le portail développeur, puis redémarre le bot.');
  const roles = [...points.get(guild.id).paliers.map(t => t.role), g.topRole].filter(Boolean);
  const bad = [...new Set(roles)].filter(id => !partie.giveable(guild.roles.cache.get(id)));
  if (bad.length) miss.push(`Je ne peux pas donner : ${bad.map(id => (guild.roles.cache.has(id) ? `<@&${id}>` : 'un rôle supprimé')).join(', ')}. Place mon rôle au-dessus et donne-moi « Gérer les rôles ».`);
  const picture = partie.soucis.get(`image ${guild.id}`);
  if (picture) miss.push(picture);
  return kit.fiche({
    title: 'État des parties',
    parts: [rooms.join('\n') || '*Aucun salon*', miss.length ? `**À régler**\n${miss.join('\n')}` : 'Tout est prêt.'],
    foot: `Réglages : ${cmd('config')}`,
  });
}
run.def('games', { cat: 'Réglages', desc: 'Voir les salons et la prochaine partie', level: 'equipe', alias: ['etat'], hidden: true, run: ctx => ctx.say(state(ctx.guild, ctx.client)) });

require('./ecran-questions');
require('./aide');

run.def('config', { cat: 'Réglages', desc: 'Régler le bot sur ce serveur', level: 'gerant', alias: ['reglages'], hidden: true, run: ctx => ctx.say(reglages.home(ctx.guild, ctx.user.id, ctx.client)) });

module.exports = run;
