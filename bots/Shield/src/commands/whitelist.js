const trust = require('../utils/trust');
const MODS = require('../settings/modules');
const { errorPayload } = require('../utils/ui');
const { fiche, note } = require('../utils/kit');

const { LABELS } = trust;
const choices = [{ name: 'Tous les modules', value: 'all' }, { name: 'Protections du serveur', value: 'protections' }, ...Object.entries(MODS).map(([v, d]) => ({ name: d.label, value: v }))];

module.exports = {
  name: 'whitelist',
  description: 'Épargner un membre, module par module',
  access: 'protection',
  args: [
    { name: 'membre', type: 'user', description: 'Membre à épargner (vide = toute la liste)' },
    { name: 'module', type: 'string', description: 'Module (vide = voir la liste)', choices },
  ],
  async run(ctx) {
    const gid = ctx.guild.id, user = ctx.args.membre, mod = ctx.args.module;
    if (!user) {
      const rows = trust.list(gid).map(([id, mods]) => `<@${id}> : ${mods}`);
      return ctx.reply(rows.length ? fiche({ title: 'Membres épargnés', parts: [rows.join('\n').slice(0, 3500)] }) : note('Personne n’est épargné pour le moment.'));
    }
    const list = trust.all(gid)[user.id] || [];
    if (!mod) return ctx.reply(note(list.length ? `<@${user.id}> est épargné pour : ${trust.names(list)}.` : `<@${user.id}> n’est épargné pour rien.`));
    if (!LABELS[mod]) return ctx.reply(errorPayload(`Je ne connais pas ce module. Il y a : ${Object.keys(LABELS).join(', ')}.`));
    // Faire confiance à quelqu'un pour les protections lui permet de tout casser : réservé aux Owners.
    if ((mod === 'all' || mod === 'protections') && ctx.rank < 2 && !ctx.client.commandGranted?.(ctx, 'whitelist')) {
      return ctx.reply(errorPayload('Seul un Owner peut choisir « Tous les modules » ou « Protections du serveur ».'));
    }
    const had = list.includes(mod);
    if (had) trust.remove(gid, user.id, mod); else trust.add(gid, user.id, mod);
    return ctx.reply(note(`<@${user.id}> ${had ? 'n’est plus épargné' : 'est maintenant épargné'} pour **${LABELS[mod]}**.`));
  },
};
