const { SlashCommandBuilder, StringSelectMenuBuilder } = require('discord.js');
const { data } = require('../utils/db');
const { text, sep, row, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('changetoken').setDescription("Enregistrer ou changer le token d'un de vos bots"),
  execute: i => {
    const subs = data.subs.filter(s => s.ownerId === i.user.id && !s.expired && !s.suspended)
      .sort((a, b) => (a.token ? 1 : 0) - (b.token ? 1 : 0) || a.id - b.id).slice(0, 25);
    if (!subs.length) return i.reply(v2e([text('*Vous n\'avez aucun abonnement actif. Utilisez `/buybot`.*')]));
    const select = new StringSelectMenuBuilder()
      .setCustomId('changetoken_select')
      .setPlaceholder('Choisissez le bot')
      .addOptions(subs.map(s => ({
        label: `${s.id}) ${s.name ?? 'Non setup'}`.slice(0, 100),
        description: s.product,
        value: String(s.id)
      })));
    return i.reply(v2e([text('## Changer le token'), sep(), text('Choisissez le bot (les bots non setup apparaissent en premier).'), row(select)]));
  }
};
