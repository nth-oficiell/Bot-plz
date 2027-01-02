const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { StringSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const { card, error, imageOf } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('delsanction')
    .setDescription('Supprimer une sanction précise d\'un utilisateur.')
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
    const sanctions = db.sanctions?.[target.id] || [];

    if (sanctions.length === 0) {
      return interaction.reply(error(`<@${target.id}> n'a aucune sanction.`, { ephemeral: true }));
    }

    // Discord limite un menu à 25 choix : les plus récentes, avec leur vrai numéro.
    const first = Math.max(0, sanctions.length - 25);
    const options = sanctions.slice(first).map((s, n) => [s, first + n]).map(([s, i]) => ({
      label: `${i + 1}. ${s.type} - ${s.date}`,
      description: (s.reason || 'Aucune raison').slice(0, 50),
      value: s.id !== undefined ? String(s.id) : `i${i}`,
    }));

    const select = new StringSelectMenuBuilder()
      .setCustomId(`delsanction_select_${target.id}`)
      .setPlaceholder('Choisir une sanction à supprimer')
      .addOptions(options);

    const row = new ActionRowBuilder().addComponents(select);

    await interaction.reply(card({
      title: 'Supprimer une sanction',
      thumb: imageOf(target),
      body: [
        `**Utilisateur :** <@${target.id}>\n**Total des sanctions :** ${sanctions.length}`,
        'Sélectionne la sanction à supprimer :',
      ],
      rows: [row],
    }));
  }
};
