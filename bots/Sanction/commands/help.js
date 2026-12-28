const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getAllCommandsUpToPerm } = require('../utils/db.js');
const { buildHelpEmbed } = require('../utils/components.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Afficher les commandes auxquelles tu as accès.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    const allCmds = getAllCommandsUpToPerm(userPerm, interaction);
    const result = buildHelpEmbed('moderation', userPerm, allCmds, allCmds.length);

    await interaction.reply({
      components: result.components,
      flags: result.flags,
    });
  }
};
