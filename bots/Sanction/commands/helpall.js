const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getAllCommandsUpToPerm } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('helpall')
    .setDescription('Afficher toutes les commandes auxquelles tu as accès sans description.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    const allCmds = getAllCommandsUpToPerm(userPerm);

    const list = allCmds.length > 0
      ? allCmds.map(c => `\`/${c}\``).join(', ')
      : 'Aucune commande accessible.';

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## Toutes les commandes`)
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Niveau actuel : \`Perm ${userPerm}\`\nCommandes visibles : **${allCmds.length}**`
        )
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(list)
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
