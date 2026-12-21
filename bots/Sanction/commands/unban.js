const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Retirer le ban d\'un utilisateur.')
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur banni').setRequired(true)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison du déban').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 9) return interaction.reply({ content: 'Permission insuffisante (Perm 9).', ephemeral: true });

    const idInput = interaction.options.getString('id').trim();
    const raison = interaction.options.getString('raison') || 'Aucune raison fournie.';

    if (!/^\d{15,21}$/.test(idInput)) {
      return interaction.reply({ content: 'ID invalide : fournis l\'ID numérique de l\'utilisateur (clic droit > Copier l\'identifiant).', ephemeral: true });
    }

    const ban = await interaction.guild.bans.fetch(idInput).catch(() => null);
    if (!ban) return interaction.reply({ content: 'Cet utilisateur n\'est pas banni.', ephemeral: true });

    try {
      await interaction.guild.members.unban(idInput, raison);
    } catch (e) {
      const why = e.code === 50013 ? 'le bot n\'a pas la permission de bannir des membres.' : (e.message || 'erreur Discord.');
      return interaction.reply({ content: `Impossible de débannir cet utilisateur : ${why}`, ephemeral: true });
    }

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Unban effectué`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Utilisateur : ${ban.user.username} (\`${idInput}\`)\nRaison : ${raison}\nModérateur : <@${interaction.user.id}>`
        )
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
