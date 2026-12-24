const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('removeabsence')
    .setDescription('Retirer ta propre absence active.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply(error('Permission insuffisante.', { ephemeral: true }));

    const db = getDb();
    if (!db.absences?.[interaction.user.id]) {
      return interaction.reply(error('Tu n\'as aucune absence active.', { ephemeral: true }));
    }

    delete db.absences[interaction.user.id];
    saveDb(db);

    await interaction.reply(card({
      title: 'Absence retirée',
      thumb: imageOf(interaction.user),
      color: GREEN,
      body: 'Ton absence a été retirée avec succès.',
    }));
  }
};
