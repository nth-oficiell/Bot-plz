const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Retirer le ban d\'un utilisateur.')
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur banni').setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison du déban').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 9) return interaction.reply({ content: 'Permission insuffisante (Perm 9).', ephemeral: true });

    const idInput = interaction.options.getString('id');
    const raison = interaction.options.getString('raison') || 'Aucune raison fournie.';

    const ban = await interaction.guild.bans.fetch(idInput).catch(() => null);
    if (!ban) return interaction.reply({ content: 'Cet utilisateur n\'est pas banni.', ephemeral: true });

    await interaction.guild.members.unban(idInput, raison).catch(() => {});

    const container = new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Unban effectué`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Utilisateur : ${ban.user.username} (\`${idInput}\`)\nRaison : ${raison}\nModérateur : <@${interaction.user.id}>`
        )
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
