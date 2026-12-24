const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const { GREEN, card, error } = require('../utils/ui.js');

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
      return interaction.reply(error('Seuls le propriétaire du bot et le propriétaire du serveur peuvent utiliser cette commande.', { ephemeral: true }));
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

    await interaction.reply(card({
      title: `Configuration Perm ${niveau}`,
      color: GREEN,
      body: [
        `Le rôle <@&${role.id}> a été **${action === 'add' ? 'ajouté à' : 'retiré de'}** la **Perm ${niveau}**.`,
        `**Rôles actuels**\n${db.perms[niveau].map(r => `· <@&${r}>`).join('\n') || 'Aucun rôle configuré.'}`,
      ],
    }, { ephemeral: true }));
  }
};
