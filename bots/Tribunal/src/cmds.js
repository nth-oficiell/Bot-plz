// Toutes les commandes. Chacune a son fichier de 2 lignes dans commands/.
const run = require('./run');
const reglages = require('./reglages');
require('./signalement');
require('./classement');
require('./demandes');
require('./fiches');
require('./divers');
require('./setupall');
require('./aide');

run.def('config', { cat: 'Réglages', desc: 'Régler le bot sur ce serveur', level: 'gerant', alias: ['reglages'], hidden: true, run: ctx => ctx.say(reglages.home(ctx.guild, ctx.user.id, ctx.client)) });

module.exports = run;
