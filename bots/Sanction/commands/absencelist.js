const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('absencelist')
    .setDescription('Afficher les absences actuellement actives.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 5) return interaction.reply({ content: 'Permission insuffisante (Perm 5).', ephemeral: true });

    const db = getDb();
    const absences = Object.values(db.absences || {});

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Liste des absences`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`Absences actives : **${absences.length}**`)
      )
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));

    if (absences.length === 0) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent('Aucune absence active.')
      );
    } else {
      const list = absences.map((a, i) =>
        `${i + 1}. <@${a.userId}> - ${a.raison} *(${a.duree})* - depuis le ${a.date}`
      ).join('\n').slice(0, 3900);
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(list)
      );
    }

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
