const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { buildUserEmbed } = require('../utils/components.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('user')
    .setDescription('Afficher les informations d\'un utilisateur.')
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

    if (!target && idInput) {
      target = await interaction.client.users.fetch(idInput).catch(() => null);
    }
    if (!target) target = interaction.user;

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply({ content: 'Membre introuvable sur ce serveur.', ephemeral: true });

    const result = buildUserEmbed(target, member);
    await interaction.reply({ components: result.components, flags: result.flags });
  }
};
