const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('removeabsence')
    .setDescription('Retirer ta propre absence active.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply({ content: 'Permission insuffisante.', ephemeral: true });

    const db = getDb();
    if (!db.absences?.[interaction.user.id]) {
      return interaction.reply({ content: 'Tu n\'as aucune absence active.', ephemeral: true });
    }

    delete db.absences[interaction.user.id];
    saveDb(db);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Absence retirée`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`Ton absence a été retirée avec succès.`)
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
