const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { buildInviteEmbed } = require('../utils/components.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('invite')
    .setDescription('Afficher les joins et leaves d\'invitations d\'un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply({ content: 'Permission insuffisante.', ephemeral: true });

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) target = interaction.user;

    const result = buildInviteEmbed(target, 0, 0, 0);
    await interaction.reply({ components: result.components, flags: result.flags });
  }
};
