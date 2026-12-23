const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { buildMuteListEmbed } = require('../utils/components.js');
const { error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mutelist')
    .setDescription('Afficher les utilisateurs actuellement mute.'),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 3) return interaction.reply(error('Permission insuffisante (Perm 3).', { ephemeral: true }));

    const db = getDb();
    const mutes = Object.values(db.mutes || {});
    const totalPages = Math.max(1, Math.ceil(mutes.length / 10));
    const result = buildMuteListEmbed(mutes, db.muteRole, 1, totalPages);
    await interaction.reply({ components: result.components, flags: result.flags });
  }
};
