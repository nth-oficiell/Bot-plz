const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { StringSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const { card, error, imageOf } = require('../utils/ui.js');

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
    if (userPerm < 7) return interaction.reply(error('Permission insuffisante (Perm 7).', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));

    const db = getDb();
    const averts = db.avertissements?.[target.id] || [];

    if (averts.length === 0) {
      return interaction.reply(error(`<@${target.id}> n'a aucun avertissement.`, { ephemeral: true }));
    }

    // Discord limite un menu à 25 choix : les plus récentes, avec leur vrai numéro.
    const first = Math.max(0, averts.length - 25);
    const options = averts.slice(first).map((a, n) => [a, first + n]).map(([a, i]) => ({
      label: `${i + 1}. Avert - ${a.date}`,
      description: (a.reason || 'Aucune raison').slice(0, 50),
      value: a.id !== undefined ? String(a.id) : `i${i}`,
    }));

    const select = new StringSelectMenuBuilder()
      .setCustomId(`removeavert_select_${target.id}`)
      .setPlaceholder('Choisir un avertissement à retirer')
      .addOptions(options);

    const row = new ActionRowBuilder().addComponents(select);

    await interaction.reply(card({
      title: 'Retirer un avertissement',
      thumb: imageOf(target),
      body: [
        `**Utilisateur :** <@${target.id}>\n**Total des avertissements :** ${averts.length}`,
        'Sélectionne l\'avertissement à retirer :',
      ],
      rows: [row],
    }));
  }
};
