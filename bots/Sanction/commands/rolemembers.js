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

    await interaction.guild.members.fetch();
    const members = role.members;
    const memberList = [...members.values()].map(m => `- <@${m.id}> (\`${m.user.username}\`)`);

    const chunks = [];
    for (let i = 0; i < memberList.length; i += 20) {
      chunks.push(memberList.slice(i, i + 20));
    }

    const container = new ContainerBuilder()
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
            : (chunks[0] || []).join('\n')
        )
      );

    await interaction.editReply({ components: [container], flags: 1 << 15 });
  }
};
