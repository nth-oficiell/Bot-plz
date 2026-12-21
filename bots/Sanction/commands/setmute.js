const { SlashCommandBuilder, PermissionFlagsBits, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize } = require('discord.js');
const { getDb, saveDb, isOwner } = require('../utils/db.js');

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
      return interaction.reply({ content: 'Seuls le propriétaire du bot et le propriétaire du serveur peuvent utiliser cette commande.', ephemeral: true });
    }
    const role = interaction.options.getRole('role');
    const db = getDb();
    db.muteRole = role.id;
    saveDb(db);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent('## Rôle mute configuré'))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`Le rôle <@&${role.id}> sera utilisé par \`/mute\` et \`/tempmute\`.`));

    await interaction.reply({ components: [container], flags: (1 << 15) | 64 });
  }
};
