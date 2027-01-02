const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { buildRoleMembersEmbed } = require('../utils/components.js');
const { membersOf } = require('../utils/members.js');
const { error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rolemembers')
    .setDescription('Afficher les membres qui possèdent un rôle.')
    .addRoleOption(opt =>
      opt.setName('role').setDescription('Rôle cible').setRequired(true)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply(error('Permission insuffisante.', { ephemeral: true }));

    const role = interaction.options.getRole('role');
    await interaction.deferReply();

    const members = await membersOf(interaction.guild, role.id);
    if (!members) return interaction.editReply(error('Impossible de charger les membres du serveur.'));
    await interaction.editReply(buildRoleMembersEmbed(role.id, members, 1));
  }
};
