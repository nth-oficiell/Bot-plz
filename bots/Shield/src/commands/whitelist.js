const db = require('../utils/db');
const protections = require('../utils/protections');
const MODS = require('../settings/modules');
const { box, text, payload, errorPayload, e, sep, footer, okPayload } = require('../utils/ui');

// « protections » : la confiance pour les protections du serveur (&secur), à part des modules anti-spam.
const LABELS = { all: 'tous les modules', protections: 'les protections du serveur', ...Object.fromEntries(Object.entries(MODS).map(([id, d]) => [id, d.label])) };
const choices = [{ name: 'Tous les modules', value: 'all' }, { name: 'Protections du serveur', value: 'protections' }, ...Object.entries(MODS).map(([v, d]) => ({ name: d.label, value: v }))];

const names = (list) => list.map((id) => LABELS[id]).filter(Boolean).join(', ');
const card = (title, body) => payload(footer(text(sep(text(box(), `## ${e('protection')}${title}`)), body)));

module.exports = {
  name: 'whitelist',
  description: 'Épargner un membre, module par module',
  access: 'protection',
  args: [
    { name: 'membre', type: 'user', description: 'Membre à épargner (vide = toute la liste)' },
    { name: 'module', type: 'string', description: 'Module (vide = voir la liste)', choices },
  ],
  async run(ctx) {
    const g = db.guild(ctx.guild.id);
    const user = ctx.args.membre, mod = ctx.args.module;
    // Première visite : la liste de Gestion est reprise avant d’être montrée ou changée.
    protections.read(ctx.guild.id);
    if (!user) {
      const rows = Object.entries(g.whitelist).filter(([, l]) => l.length).map(([id, l]) => `<@${id}> : ${names(l)}`);
      return ctx.reply(card('Whitelist', rows.join('\n').slice(0, 3500) || 'Aucun membre épargné.'));
    }
    const list = g.whitelist[user.id] || [];
    if (!mod) return ctx.reply(card('Whitelist', `<@${user.id}>\n${names(list) || 'Aucun module épargné.'}`));
    if (!LABELS[mod]) return ctx.reply(errorPayload(`Module inconnu. Modules : ${Object.keys(LABELS).join(', ')}`));
    // Faire confiance à quelqu'un pour les protections lui permet de tout casser : réservé aux Owners.
    if ((mod === 'all' || mod === 'protections') && ctx.rank < 2 && !ctx.client.commandGranted?.(ctx, 'whitelist')) {
      return ctx.reply(errorPayload('Seul un Owner peut choisir « Tous les modules » ou « Protections du serveur ».'));
    }
    const i = list.indexOf(mod);
    if (i >= 0) list.splice(i, 1); else list.push(mod);
    if (list.length) g.whitelist[user.id] = list; else delete g.whitelist[user.id];
    db.save();
    return ctx.reply(okPayload(`<@${user.id}> ${i >= 0 ? 'n\'est plus épargné' : 'est maintenant épargné'} pour **${LABELS[mod]}**.`));
  },
};
