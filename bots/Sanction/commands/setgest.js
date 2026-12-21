const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setgest')
    .setDescription('Configurer les rôles d\'une gestion (staff/abus/animateur).')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(opt =>
      opt.setName('type')
        .setDescription('Type de gestion')
        .setRequired(true)
        .addChoices(
          { name: 'Gestion Staff', value: 'staff' },
          { name: 'Gestion Abus', value: 'abus' },
          { name: 'Animateur', value: 'animateur' },
        )
    )
    .addRoleOption(opt =>
      opt.setName('role')
        .setDescription('Rôle à associer à cette gestion')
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

    const type = interaction.options.getString('type');
    const role = interaction.options.getRole('role');
    const action = interaction.options.getString('action') || 'add';

    const db = getDb();
    if (!db.gestions) db.gestions = { staff: [], abus: [], animateur: [] };
    if (!db.gestions[type]) db.gestions[type] = [];

    if (action === 'add') {
      if (!db.gestions[type].includes(role.id)) {
        db.gestions[type].push(role.id);
      }
    } else {
      db.gestions[type] = db.gestions[type].filter(id => id !== role.id);
    }

    saveDb(db);

    const labelMap = { staff: 'Gestion Staff', abus: 'Gestion Abus', animateur: 'Animateur' };
    const label = labelMap[type];

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## Configuration ${label}`)
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          action === 'add'
            ? `Le rôle <@&${role.id}> a été **ajouté** à **${label}**.`
            : `Le rôle <@&${role.id}> a été **retiré** de **${label}**.`
        )
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true)
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Rôles actuels - ${label} :\n${db.gestions[type].length > 0
            ? db.gestions[type].map(r => `- <@&${r}>`).join('\n')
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
