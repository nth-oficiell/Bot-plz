const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clearsanction')
    .setDescription('Supprimer toutes les sanctions d\'un utilisateur.')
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
    const count = db.sanctions?.[target.id]?.length || 0;
    if (db.sanctions) db.sanctions[target.id] = [];
    if (db.avertissements) db.avertissements[target.id] = [];
    saveDb(db);

    await interaction.reply(card({
      title: 'Sanctions effacées',
      thumb: imageOf(target),
      color: GREEN,
      body: `**Utilisateur :** <@${target.id}>\n**Sanctions supprimées :** ${count}\n**Modérateur :** <@${interaction.user.id}>`,
    }, { notify: target.id }));
  }
};
