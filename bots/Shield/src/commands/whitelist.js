const db = require('../utils/db');
const MODS = require('../settings/modules');
const { box, text, payload, errorPayload, e, sep, footer, okPayload } = require('../utils/ui');

const choices = [{ name: 'Tous les modules', value: 'all' }, ...Object.entries(MODS).map(([v, d]) => ({ name: d.label, value: v }))];

module.exports = {
  name: 'whitelist',
  description: 'Épargner un membre, module par module',
  access: 'protection',
  args: [
    { name: 'membre', type: 'user', required: true, description: 'Membre à épargner' },
    { name: 'module', type: 'string', description: 'Module (vide = voir la liste)', choices },
  ],
  async run(ctx) {
    const g = db.guild(ctx.guild.id);
    const user = ctx.args.membre, mod = ctx.args.module;
    const list = (g.whitelist[user.id] ||= []);
    if (!mod) {
      const names = list.map((id) => (id === 'all' ? 'Tous les modules' : MODS[id]?.label)).filter(Boolean);
      return ctx.reply(payload(footer(text(sep(text(box(), `## ${e('protection')}Whitelist\n<@${user.id}>`)), `${names.length ? names.map((n) => `- ${n}`).join('\n') : 'Aucun module épargné.'}`))));
    }
    if (mod !== 'all' && !MODS[mod]) return ctx.reply(errorPayload(`Module inconnu. Modules : all, ${Object.keys(MODS).join(', ')}`));
    const i = list.indexOf(mod);
    if (i >= 0) list.splice(i, 1); else list.push(mod);
    if (!list.length) delete g.whitelist[user.id];
    db.save();
    const label = mod === 'all' ? 'tous les modules' : MODS[mod].label;
    return ctx.reply(okPayload(`<@${user.id}> ${i >= 0 ? 'n\'est plus épargné' : 'est maintenant épargné'} pour **${label}**.`));
  },
};
