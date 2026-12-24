const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { card, error, fit, imageOf } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('absencelist')
    .setDescription('Afficher les absences actuellement actives.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 5) return interaction.reply(error('Permission insuffisante (Perm 5).', { ephemeral: true }));

    const db = getDb();
    const absences = Object.values(db.absences || {});

    await interaction.reply(card({
      title: 'Liste des absences',
      thumb: imageOf(interaction.guild),
      body: absences.length
        ? fit(absences.map((a, i) => `**${i + 1}.** <@${a.userId}> · ${a.raison}\n-# └ Durée : ${a.duree} · depuis le ${a.date}`))
        : 'Aucune absence active.',
      desc: `**${absences.length}** absence(s) active(s)`,
    }));
  }
};
