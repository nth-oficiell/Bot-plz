const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { buildAbsenceEmbed } = require('../utils/components.js');
const { error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('absencelist')
    .setDescription('Afficher les absences actuellement actives.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 5) return interaction.reply(error('Permission insuffisante (Perm 5).', { ephemeral: true }));

    const absences = Object.values(getDb().absences || {});
    await interaction.reply(buildAbsenceEmbed(absences, interaction.guild, 1));
  }
};
