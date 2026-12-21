const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('absence')
    .setDescription('Définir ta propre absence.')
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison de l\'absence').setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('duree').setDescription('Durée estimée').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply({ content: 'Permission insuffisante.', ephemeral: true });

    const raison = interaction.options.getString('raison');
    const duree = interaction.options.getString('duree') || 'Non précisée';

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

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Absence enregistrée`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Utilisateur : <@${interaction.user.id}>\nRaison : ${raison}\nDurée : ${duree}\nDate : ${db.absences[interaction.user.id].date}`
        )
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
