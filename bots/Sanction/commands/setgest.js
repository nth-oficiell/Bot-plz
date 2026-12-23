const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const { GREEN, card, error } = require('../utils/ui.js');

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
      return interaction.reply(error('Seuls le propriétaire du bot et le propriétaire du serveur peuvent utiliser cette commande.', { ephemeral: true }));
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

    await interaction.reply(card({
      title: `Configuration ${label}`,
      color: GREEN,
      body: [
        `Le rôle <@&${role.id}> a été **${action === 'add' ? 'ajouté à' : 'retiré de'}** **${label}**.`,
        `**Rôles actuels**\n${db.gestions[type].map(r => `· <@&${r}>`).join('\n') || 'Aucun rôle configuré.'}`,
      ],
    }, { ephemeral: true }));
  }
};
