const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');
const { GREEN, card, error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setmute')
    .setDescription('Configurer le rôle utilisé pour les mutes.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addRoleOption(opt =>
      opt.setName('role').setDescription('Rôle mute').setRequired(true)
    ),

  async execute(interaction) {
    if (!isOwner(interaction.member)) {
      return interaction.reply(error('Seuls le propriétaire du bot et le propriétaire du serveur peuvent utiliser cette commande.', { ephemeral: true }));
    }
    const role = interaction.options.getRole('role');
    const db = getDb();
    db.muteRole = role.id;
    saveDb(db);

    await interaction.reply(card({
      title: 'Rôle mute configuré',
      color: GREEN,
      body: `Le rôle <@&${role.id}> sera utilisé par \`/mute\` et \`/tempmute\`.`,
    }, { ephemeral: true }));
  }
};
