const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { buildBanListEmbed } = require('../utils/components.js');
const { error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('banlist')
    .setDescription('Afficher les utilisateurs actuellement bannis.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 6) return interaction.reply(error('Permission insuffisante (Perm 6).', { ephemeral: true }));

    await interaction.deferReply();
    let bans;
    try {
      bans = await interaction.guild.bans.fetch();
    } catch {
      await interaction.editReply(error('Impossible de lire la liste des bannis : il manque au bot la permission "Bannir des membres".'));
      return;
    }
    const banArray = [...bans.values()];
    const totalPages = Math.max(1, Math.ceil(banArray.length / 15));
    const pageItems = banArray.slice(0, 15);
    const result = buildBanListEmbed({ total: banArray.length, items: pageItems }, 1, totalPages);
    await interaction.editReply({ components: result.components, flags: result.flags });
  }
};
