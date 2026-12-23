const db = require('../utils/db');
const { isEnvSystem } = require('../utils/perms');
const { box, text, payload, errorPayload, e, sep, footer } = require('../utils/ui');

module.exports = {
  name: 'systeme', slash: false,
  description: 'Ajouter ou retirer un système',
  access: 'system',
  args: [{ name: 'membre', type: 'user', description: 'Membre (vide = liste)' }],
  async run(ctx) {
    const list = db.systems();
    const u = ctx.args.membre;
    let note = '';
    if (u) {
      if (isEnvSystem(u.id)) return ctx.reply(errorPayload('Ce compte est le propriétaire du bot, il est Système en permanence.'));
      const i = list.indexOf(u.id);
      if (i >= 0) { list.splice(i, 1); note = `<@${u.id}> n'est plus Système.\n\n`; } else { list.push(u.id); note = `<@${u.id}> est maintenant Système.\n\n`; }
      db.save();
    }
    return ctx.reply(payload(footer(text(sep(text(box(), `## ${e('permissions')}Systèmes`)), `${note}${list.length ? list.map((id) => `<@${id}>`).join('\n') : 'Aucun système ajouté via commande.'}`))));
  },
};
