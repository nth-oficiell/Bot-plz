const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { card, error } = require('../utils/ui.js');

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

    try {
      await interaction.guild.members.fetch();
    } catch {
      await interaction.editReply(error('Impossible de charger les membres du serveur.'));
      return;
    }
    const members = role.members;
    const memberList = [...members.values()].map(m => `- <@${m.id}> (\`${m.user.username}\`)`);

    const shown = memberList.slice(0, 20);
    if (memberList.length > shown.length) {
      shown.push(`... et **${memberList.length - shown.length}** autre(s) membre(s).`);
    }

    await interaction.editReply(card({
      title: 'Membres avec le rôle',
      body: members.size === 0 ? 'Aucun membre ne possède ce rôle.' : shown.join('\n'),
      desc: `<@&${role.id}> · **${members.size}** membre(s)`,
    }));
  }
};
