const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { buildRankEmbed } = require('../utils/components.js');
const { error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Ouvrir le panneau de rank d\'un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur')
        .setDescription('Utilisateur cible (optionnel)')
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id')
        .setDescription('ID de l\'utilisateur (optionnel)')
        .setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 6) {
      return interaction.reply(error('Vous n\'avez pas la permission requise (Perm 6).', { ephemeral: true }));
    }

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');

    if (!target && idInput) {
      target = await interaction.client.users.fetch(idInput).catch(() => null);
    }

    if (!target) {
      return interaction.reply(error('Sélectionne un membre dans la liste ou fournis un ID valide.', { ephemeral: true }));
    }

    const db = getDb();
    const defaultPerm = 1;
    const result = buildRankEmbed(target, defaultPerm, db);

    await interaction.reply({
      components: result.components,
      flags: result.flags,
    });
  }
};
