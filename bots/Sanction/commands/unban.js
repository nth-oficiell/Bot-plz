const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');
const panel = require('../utils/panel.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Retirer le ban d\'un utilisateur.')
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur banni').setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison du déban').setMaxLength(500).setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 9) return interaction.reply(error('Permission insuffisante (Perm 9).', { ephemeral: true }));

    const idInput = interaction.options.getString('id').trim();
    const raison = (interaction.options.getString('raison') || 'Aucune raison fournie.').slice(0, 500);

    if (!/^\d{15,21}$/.test(idInput)) {
      return interaction.reply(error('ID invalide : fournis l\'ID numérique de l\'utilisateur (clic droit > Copier l\'identifiant).', { ephemeral: true }));
    }

    const ban = await interaction.guild.bans.fetch(idInput).catch(() => null);
    if (!ban) return interaction.reply(error('Cet utilisateur n\'est pas banni.', { ephemeral: true }));

    try {
      await interaction.guild.members.unban(idInput, raison);
    } catch (e) {
      const why = e.code === 50013 ? 'le bot n\'a pas la permission de bannir des membres.' : (e.message || 'erreur Discord.');
      return interaction.reply(error(`Impossible de débannir cet utilisateur : ${why}`, { ephemeral: true }));
    }

    await interaction.reply(card({
      title: 'Unban effectué',
      thumb: imageOf(ban.user),
      color: GREEN,
      body: [
        `**Utilisateur :** ${ban.user.username} (\`${idInput}\`)\n**Raison :** ${raison}`,
        `**Modérateur :** <@${interaction.user.id}>`,
      ],
    }));
    await panel.after(interaction, ban.user, { type: 'Unban', reason: raison, quiet: true });
  }
};
