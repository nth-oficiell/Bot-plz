const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setchefgestion')
    .setDescription('Configurer les rôles de Chef gestion (Perm 7).')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addRoleOption(opt =>
      opt.setName('role')
        .setDescription('Rôle à associer à Chef gestion')
        .setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('action')
        .setDescription('Ajouter ou retirer le rôle')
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

    const role = interaction.options.getRole('role');
    const action = interaction.options.getString('action') || 'add';

    const db = getDb();
    if (!db.chefGestion) db.chefGestion = [];

    if (action === 'add') {
      if (!db.chefGestion.includes(role.id)) {
        db.chefGestion.push(role.id);
      }
    } else {
      db.chefGestion = db.chefGestion.filter(id => id !== role.id);
    }

    saveDb(db);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## Configuration Chef gestion`)
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          action === 'add'
            ? `Le rôle <@&${role.id}> a été **ajouté** à **Chef gestion**.`
            : `Le rôle <@&${role.id}> a été **retiré** de **Chef gestion**.`
        )
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Rôles actuels - Chef gestion :\n${db.chefGestion.length > 0
            ? db.chefGestion.map(r => `- <@&${r}>`).join('\n')
            : 'Aucun rôle configuré.'}`
        )
      );

    await interaction.reply({
      components: [container],
      flags: 1 << 15,
      ephemeral: true,
    });
  }
};
