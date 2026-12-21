const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rolemembers')
    .setDescription('Afficher les membres qui possèdent un rôle.')
    .addRoleOption(opt =>
      opt.setName('role').setDescription('Rôle cible').setRequired(true)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply({ content: 'Permission insuffisante.', ephemeral: true });

    const role = interaction.options.getRole('role');
    await interaction.deferReply();

    try {
      await interaction.guild.members.fetch();
    } catch {
      await interaction.editReply({ content: 'Impossible de charger les membres du serveur.' });
      return;
    }
    const members = role.members;
    const memberList = [...members.values()].map(m => `- <@${m.id}> (\`${m.user.username}\`)`);

    const shown = memberList.slice(0, 20);
    if (memberList.length > shown.length) {
      shown.push(`... et **${memberList.length - shown.length}** autre(s) membre(s).`);
    }

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Membres avec le rôle`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Rôle : <@&${role.id}>\nTotal : **${members.size}** membre(s)`
        )
      )
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          members.size === 0
            ? 'Aucun membre ne possède ce rôle.'
            : shown.join('\n')
        )
      );

    await interaction.editReply({ components: [container], flags: 1 << 15 });
  }
};
