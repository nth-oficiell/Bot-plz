const { SlashCommandBuilder } = require('discord.js');
const { data } = require('../utils/db');
const { text, sep, v2e } = require('../utils/ui');
const R = require('../utils/rewards');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('fidelite')
    .setDescription('Tes points de fidélité, et les échanger contre un mois')
    .addSubcommand(sc => sc.setName('points').setDescription('Voir tes points'))
    .addSubcommand(sc => sc.setName('echanger').setDescription(`Échanger ${R.POINTS_FOR_MONTH} points contre un mois sur un bot`)
      .addIntegerOption(o => o.setName('bot').setDescription('Le bot à prolonger').setRequired(true).setAutocomplete(true))),
  autocomplete: i => i.respond(data.subs.filter(s => s.ownerId === i.user.id).slice(0, 25)
    .map(s => ({ name: `${s.name || s.product} (n°${s.id})`.slice(0, 100), value: s.id }))).catch(() => {}),
  execute: i => {
    if (i.options.getSubcommand() === 'echanger') {
      const r = R.redeem(i.user.id, i.options.getInteger('bot'));
      if (r.error) return i.reply(v2e([text(r.error)]));
      return i.reply(v2e([text(`C’est fait : **${r.sub.product}** n°${r.sub.id} gagne un mois. Il te reste ${r.left} points.`)]));
    }
    const u = R.user(i.user.id);
    return i.reply(v2e([
      text('## Tes points de fidélité'), sep(),
      text(`Tu as **${u.points} points**.\n\nTu gagnes 1 point par euro dépensé. ${R.POINTS_FOR_MONTH} points = un mois offert, avec \`/fidelite echanger\`.`)
    ]));
  }
};
