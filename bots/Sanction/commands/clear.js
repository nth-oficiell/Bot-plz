const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { GREEN, card, error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Supprimer plusieurs messages du salon.')
    .addIntegerOption(opt =>
      opt.setName('nombre').setDescription('Nombre de messages à supprimer (1-100)').setRequired(true).setMinValue(1).setMaxValue(100)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 6) return interaction.reply(error('Permission insuffisante (Perm 6).', { ephemeral: true }));

    const nombre = interaction.options.getInteger('nombre');
    await interaction.deferReply({ ephemeral: true });

    let deleted;
    try {
      deleted = await interaction.channel.bulkDelete(nombre, true);
    } catch (e) {
      const why = e.code === 50013
        ? 'le bot n\'a pas la permission de gérer les messages.'
        : 'les messages de plus de 14 jours ne peuvent pas être supprimés en masse.';
      await interaction.editReply(error(`Impossible de supprimer les messages : ${why}`));
      return;
    }
    const count = deleted?.size ?? 0;

    await interaction.editReply(card({
      title: 'Messages supprimés',
      color: GREEN,
      body: `**${count}** message(s) supprimé(s) dans <#${interaction.channelId}>.`,
    }));
  }
};
