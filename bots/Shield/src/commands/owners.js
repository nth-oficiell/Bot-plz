const db = require('../utils/db');
const { box, text, payload, errorPayload, e, sep, footer } = require('../utils/ui');

module.exports = {
  name: 'owners',
  description: 'Ajouter ou retirer un Owner',
  access: 'system',
  args: [{ name: 'membre', type: 'user', description: 'Membre à ajouter ou retirer (vide = liste)' }],
  async run(ctx) {
    const g = db.guild(ctx.guild.id);
    const u = ctx.args.membre;
    let note = '';
    if (u) {
      if (u.id === ctx.guild.ownerId) return ctx.reply(errorPayload('Le propriétaire du serveur est déjà Owner.'));
      const i = g.owners.indexOf(u.id);
      if (i >= 0) { g.owners.splice(i, 1); note = `<@${u.id}> n'est plus Owner.\n\n`; } else { g.owners.push(u.id); note = `<@${u.id}> est maintenant Owner.\n\n`; }
      db.save();
    }
    return ctx.reply(payload(footer(text(sep(text(box(), `## ${e('permissions')}Owners`)), `${note}${g.owners.length ? g.owners.map((id) => `<@${id}>`).join('\n') : 'Aucun Owner ajouté (le propriétaire du serveur l\'est toujours).'}`))));
  },
};
