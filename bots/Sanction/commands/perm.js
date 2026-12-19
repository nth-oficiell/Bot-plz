const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { buildPermEmbed } = require('../utils/components.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('perm')
    .setDescription('Afficher les rôles configurés pour chaque permission.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply({ content: 'Permission insuffisante.', ephemeral: true });

    const db = getDb();
    const result = buildPermEmbed(db);
    await interaction.reply({ components: result.components, flags: result.flags });
  }
};
