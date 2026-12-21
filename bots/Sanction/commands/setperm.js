const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder,
  SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setperm')
    .setDescription('Configurer le rôle associé à une permission.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addIntegerOption(opt =>
      opt.setName('niveau')
        .setDescription('Niveau de permission (1 à 12)')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(12)
    )
    .addRoleOption(opt =>
      opt.setName('role')
        .setDescription('Rôle à associer à ce niveau')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('action')
        .setDescription('Ajouter ou retirer le rôle de cette perm')
        .setRequired(false)
        .addChoices(
          { name: 'Ajouter', value: 'add' },
          { name: 'Retirer', value: 'remove' },
        )
    ),

  async execute(interaction) {
    if (!isOwner(interaction.member)) {
      return interaction.reply({ content: 'Seuls le propriétaire du bot et le propriétaire du serveur peuvent utiliser cette commande.', ephemeral: true });
    }

    const niveau = interaction.options.getInteger('niveau');
    const role = interaction.options.getRole('role');
    const action = interaction.options.getString('action') || 'add';

    const db = getDb();
    if (!db.perms[niveau]) db.perms[niveau] = [];

    if (action === 'add') {
      if (!db.perms[niveau].includes(role.id)) {
        db.perms[niveau].push(role.id);
      }
    } else {
      db.perms[niveau] = db.perms[niveau].filter(id => id !== role.id);
    }

    saveDb(db);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## Configuration Perm ${niveau}`)
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          action === 'add'
            ? `Le rôle <@&${role.id}> a été **ajouté** à la **Perm ${niveau}**.`
            : `Le rôle <@&${role.id}> a été **retiré** de la **Perm ${niveau}**.`
        )
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Rôles actuels sur Perm ${niveau} : ${db.perms[niveau].length > 0 ? db.perms[niveau].map(r => `<@&${r}>`).join(', ') : 'Aucun'}`
        )
      );

    await interaction.reply({
      components: [container],
      flags: 1 << 15,
      ephemeral: true,
    });
  }
};
