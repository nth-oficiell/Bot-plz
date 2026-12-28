const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getAllCommandsUpToPerm } = require('../utils/db.js');
const { card, imageOf } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('helpall')
    .setDescription('Afficher toutes les commandes auxquelles tu as accès sans description.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    const allCmds = getAllCommandsUpToPerm(userPerm, interaction);

    const list = allCmds.length > 0
      ? allCmds.map(c => `\`/${c}\``).join(', ')
      : 'Aucune commande accessible.';

    await interaction.reply(card({
      title: 'Toutes les commandes',
      thumb: imageOf(interaction.client.user),
      body: list,
      desc: `**Niveau :** Perm ${userPerm} · **Commandes visibles :** ${allCmds.length}`,
    }));
  }
};
