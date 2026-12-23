const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const { GREEN, card, error } = require('../utils/ui.js');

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
      return interaction.reply(error('Seuls le propriétaire du bot et le propriétaire du serveur peuvent utiliser cette commande.', { ephemeral: true }));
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

    await interaction.reply(card({
      title: 'Configuration Chef gestion',
      color: GREEN,
      body: [
        `Le rôle <@&${role.id}> a été **${action === 'add' ? 'ajouté à' : 'retiré de'}** **Chef gestion**.`,
        `**Rôles actuels**\n${db.chefGestion.map(r => `· <@&${r}>`).join('\n') || 'Aucun rôle configuré.'}`,
      ],
    }, { ephemeral: true }));
  }
};
