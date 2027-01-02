const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('absence')
    .setDescription('Définir ta propre absence.')
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison de l\'absence').setMaxLength(500).setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('duree').setDescription('Durée estimée').setMaxLength(100).setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply(error('Permission insuffisante.', { ephemeral: true }));

    const raison = interaction.options.getString('raison').slice(0, 500);
    const duree = (interaction.options.getString('duree') || 'Non précisée').slice(0, 100);

    const db = getDb();
    if (!db.absences) db.absences = {};
    db.absences[interaction.user.id] = {
      userId: interaction.user.id,
      username: interaction.user.username,
      raison,
      duree,
      date: new Date().toLocaleDateString('fr-FR'),
    };
    saveDb(db);

    await interaction.reply(card({
      title: 'Absence enregistrée',
      thumb: imageOf(interaction.user),
      color: GREEN,
      body: `**Membre :** <@${interaction.user.id}>\n**Raison :** ${raison}\n**Durée :** ${duree}\n**Date :** ${db.absences[interaction.user.id].date}`,
    }));
  }
};
