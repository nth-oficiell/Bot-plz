const db = require('../utils/db');
const { box, text, sep, payload, errorPayload, e, footer } = require('../utils/ui');

const GROUPS = { protection: 'Protection (panel, whitelist, scan, config)', blacklist: 'Blacklist (blacklist, unbl, blinfo, bllist)' };

module.exports = {
  name: 'permission',
  description: 'Groupes de permissions des commandes',
  access: 'owner',
  args: [
    { name: 'groupe', type: 'string', description: 'Groupe', choices: Object.keys(GROUPS).map((k) => ({ name: k, value: k })) },
    { name: 'role', type: 'role', description: 'Rôle à ajouter ou retirer' },
  ],
  async run(ctx) {
    const g = db.guild(ctx.guild.id);
    const { groupe, role } = ctx.args;
    if (groupe && !GROUPS[groupe]) return ctx.reply(errorPayload('Groupe inconnu : protection ou blacklist.'));
    if (groupe && role) {
      const list = g.perms[groupe];
      const i = list.indexOf(role.id);
      if (i >= 0) list.splice(i, 1); else list.push(role.id);
      db.save();
    }
    const c = box();
    text(c, `## ${e('permissions')}Groupes de permissions\n-# Les Owners ont accès à tout. Relance la commande avec un groupe et un rôle pour l'ajouter ou le retirer.`);
    for (const [k, label] of Object.entries(GROUPS)) {
      sep(c);
      text(c, `**${label}**\n${g.perms[k].length ? g.perms[k].map((r) => `<@&${r}>`).join(' ') : 'Aucun rôle'}`);
    }
    return ctx.reply(payload(footer(c)));
  },
};
