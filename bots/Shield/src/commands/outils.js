// Ce que +secur avait autour de lui dans le bot Gestion, sous les mêmes noms.
const db = require('../utils/db');
const jg = require('../utils/joinguard');
const mots = require('../utils/mots');
const captcha = require('../utils/captcha');
const lockdown = require('../utils/lockdown');
const trust = require('../utils/trust');
const botconfig = require('../utils/botconfig');
const panel = require('./panel');
const { errorPayload } = require('../utils/ui');
const { note, plural } = require('../utils/kit');

const pick = (values) => Object.entries(values).map(([value, name]) => ({ name, value }));
const command = (name, description, args, run, more) => ({ name, description, access: 'owner', args, run, ...more });
const show = (ctx, part) => ctx.reply(panel.SECTIONS[part].view(ctx.guild, ctx.user.id));
const usage = (ctx, text) => ctx.reply(errorPayload(`Écris \`${botconfig.prefix()}${text}\`.`));

module.exports = [
  command('bypass', 'Personnes de confiance, jamais sanctionnées par les sécurités', [
    { name: 'action', type: 'string', description: 'Vide = voir la liste', choices: pick({ add: 'Ajouter', remove: 'Retirer', list: 'Voir la liste' }) },
    { name: 'membre', type: 'user', description: 'Le membre à ajouter ou à retirer' },
  ], async (ctx) => {
    const { action = 'list', membre } = ctx.args, gid = ctx.guild.id;
    if (!action || action === 'list') return show(ctx, 'confiance');
    if (!['add', 'remove'].includes(action) || !membre) return usage(ctx, 'bypass <add|remove> <@membre>');
    const had = trust.trusted(gid, membre.id);
    if (action === 'add') {
      if (had) return ctx.reply(note(`<@${membre.id}> est déjà une personne de confiance.`));
      trust.add(gid, membre.id);
      return ctx.reply(note(`<@${membre.id}> est maintenant une personne de confiance.`, 'Les sécurités ne le sanctionnent plus.'));
    }
    if (!had) return ctx.reply(note(`<@${membre.id}> n’est pas une personne de confiance.`));
    for (const mod of ['protections', 'all']) trust.remove(gid, membre.id, mod);
    return ctx.reply(note(`<@${membre.id}> n’est plus une personne de confiance.`));
  }),

  command('agecompte', 'Refuser les comptes Discord trop récents', [
    { name: 'jours', type: 'string', required: true, description: 'Âge minimum en jours, 0 pour n’en demander aucun' },
  ], async (ctx) => {
    const n = Number(ctx.args.jours), [lo, hi] = jg.LIMITS.minAgeDays;
    if (!Number.isInteger(n) || n < lo || n > hi) return ctx.reply(errorPayload(`Donne un nombre de jours entre ${lo} et ${hi}.`));
    jg.setAge(ctx.guild.id, n);
    return ctx.reply(n ? note(`Les comptes de moins de **${plural(n, 'jour')}** sont refusés à leur arrivée.`, 'Ils reçoivent un message privé qui leur explique.') : note('Il n’y a plus d’âge minimum pour les comptes.'));
  }),

  command('lockdown', 'Bloquer ou rouvrir tous les salons écrits', [
    { name: 'etat', type: 'string', required: true, description: 'on pour bloquer, off pour rouvrir', choices: pick({ on: 'Bloquer', off: 'Rouvrir' }) },
  ], async (ctx) => {
    const { etat } = ctx.args;
    if (etat !== 'on' && etat !== 'off') return usage(ctx, 'lockdown <on|off>');
    await ctx.wait?.();
    return ctx.reply(note(await lockdown.run(ctx.guild, etat === 'on', ctx.user.tag || ctx.user.id)));
  }),

  command('filtre', 'Mots interdits : voir, ajouter, retirer', [
    { name: 'action', type: 'string', description: 'Vide = voir la liste', choices: pick({ voir: 'Voir', ajouter: 'Ajouter', retirer: 'Retirer', vider: 'Tout retirer' }) },
    { name: 'mots', type: 'string', description: 'Séparés par des virgules', rest: true },
  ], async (ctx) => {
    const { action, mots: text } = ctx.args, gid = ctx.guild.id;
    if (action && !['voir', 'ajouter', 'retirer', 'vider'].includes(action)) return usage(ctx, 'filtre <voir|ajouter|retirer|vider> [mots]');
    if ((action === 'ajouter' || action === 'retirer') && !text) return usage(ctx, `filtre ${action} mot1, mot2`);
    if (action === 'ajouter') mots.add(gid, text);
    if (action === 'retirer') mots.remove(gid, text);
    if (action === 'vider') mots.empty(gid);
    return show(ctx, 'mots');
  }),

  command('captcha', 'Vérification par image : un code à recopier pour avoir un rôle', [
    { name: 'role', type: 'role', description: 'Rôle donné après la vérification (vide = voir le réglage)' },
    { name: 'salon', type: 'channel', description: 'Salon du message (vide = ici)' },
  ], async (ctx) => {
    if (!ctx.args.role) return show(ctx, 'captcha');
    return ctx.reply(note(await captcha.install(ctx.guild, ctx.member, ctx.args.role, ctx.args.salon || ctx.channel)));
  }, { handler: { ns: 'captcha', public: true, handle: captcha.handle } }),

  command('raidmode', 'Mode raid doux : ralentit le serveur pendant une vague d’arrivées', [], (ctx) => show(ctx, 'doux')),

  command('raidlog', 'Choisir le salon de logs de Shield', [
    { name: 'salon', type: 'channel', description: 'Vide = voir le réglage' },
  ], async (ctx) => {
    const { salon } = ctx.args;
    if (!salon) return show(ctx, 'logs');
    db.guild(ctx.guild.id).logChannel = salon.id;
    db.save();
    return ctx.reply(note(`Shield écrit maintenant ses logs dans <#${salon.id}>.`));
  }),
];
