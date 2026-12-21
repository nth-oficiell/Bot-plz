const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  ButtonBuilder, ButtonStyle, ActionRowBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('banner')
    .setDescription('Afficher la bannière d\'un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 2) return interaction.reply({ content: 'Permission insuffisante (Perm 2).', ephemeral: true });

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply({ content: 'Sélectionne un membre ou fournis un ID valide.', ephemeral: true });

    const fullUser = await interaction.client.users.fetch(target.id, { force: true });
    const bannerURL = fullUser.bannerURL({ size: 1024 });

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Bannière`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`Utilisateur : <@${target.id}>`)
      )
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));

    if (!bannerURL) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent('Cet utilisateur n\'a pas de bannière de compte.')
      );
      return interaction.reply({ components: [container], flags: 1 << 15 });
    }

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Bannière compte')
        .setStyle(ButtonStyle.Link)
        .setURL(bannerURL)
    );

    const gallery = new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL(bannerURL)
    );

    await interaction.reply({ components: [container, gallery, row], flags: 1 << 15 });
  }
};
