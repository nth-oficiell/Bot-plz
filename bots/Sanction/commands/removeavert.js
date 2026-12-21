const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  StringSelectMenuBuilder, ActionRowBuilder
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('removeavert')
    .setDescription('Retirer un avertissement précis d\'un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 7) return interaction.reply({ content: 'Permission insuffisante (Perm 7).', ephemeral: true });

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply({ content: 'Sélectionne un membre ou fournis un ID valide.', ephemeral: true });

    const db = getDb();
    const averts = db.avertissements?.[target.id] || [];

    if (averts.length === 0) {
      return interaction.reply({ content: `<@${target.id}> n'a aucun avertissement.`, ephemeral: true });
    }

    const options = averts.slice(0, 25).map((a, i) => ({
      label: `${i + 1}. Avert - ${a.date}`,
      description: (a.reason || 'Aucune raison').slice(0, 50),
      value: a.id !== undefined ? String(a.id) : `i${i}`,
    }));

    const select = new StringSelectMenuBuilder()
      .setCustomId(`removeavert_select_${target.id}`)
      .setPlaceholder('Choisir un avertissement à retirer')
      .addOptions(options);

    const row = new ActionRowBuilder().addComponents(select);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Retirer un avertissement`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Utilisateur : <@${target.id}>\nTotal avertissements : **${averts.length}**\nSélectionne l\'avertissement à retirer :`
        )
      );

    await interaction.reply({ components: [container, row], flags: 1 << 15 });
  }
};
