const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb } = require('../utils/db.js');
const { buildGestionEmbed, gestionOf } = require('../utils/components.js');
const { error } = require('../utils/ui.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('gestion')
    .setDescription('Attribuer une gestion configurée à un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur')
        .setDescription('Utilisateur cible')
        .setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id')
        .setDescription('ID de l\'utilisateur')
        .setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 7) {
      return interaction.reply(error('Tu n’as pas la permission demandée (Perm 7).', { ephemeral: true }));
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
    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    const result = buildGestionEmbed(target, db, null, gestionOf(member, db));

    await interaction.reply({
      components: result.components,
      flags: result.flags,
    });
  }
};
