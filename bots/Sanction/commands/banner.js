const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm } = require('../utils/db.js');
const { card, error, linkRow } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('banner')
    .setDescription('Afficher la bannière d\'un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 2) return interaction.reply(error('Permission insuffisante (Perm 2).', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));

    const fullUser = await interaction.client.users.fetch(target.id, { force: true }).catch(() => target);
    const bannerURL = fullUser.bannerURL({ size: 1024 });

    await interaction.reply(card({
      title: 'Bannière',
      body: bannerURL ? `**Utilisateur :** <@${target.id}>` : `<@${target.id}> n'a pas de bannière de compte.`,
      image: bannerURL,
      rows: bannerURL ? [linkRow('Ouvrir l\'image', bannerURL)] : [],
    }));
  }
};
