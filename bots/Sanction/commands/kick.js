const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Expulser un utilisateur du serveur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 8) return interaction.reply({ content: 'Permission insuffisante (Perm 8).', ephemeral: true });

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    const raison = interaction.options.getString('raison') || 'Aucune raison fournie.';

    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply({ content: 'Sélectionne un membre ou fournis un ID valide.', ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply({ content: 'Membre introuvable.', ephemeral: true });

    await member.kick(raison).catch(() => {});

    const db = getDb();
    if (!db.sanctions) db.sanctions = {};
    if (!db.sanctions[target.id]) db.sanctions[target.id] = [];
    db.sanctions[target.id].push({ type: 'Kick', reason: raison, moderator: interaction.user.id, date: new Date().toLocaleDateString('fr-FR') });
    saveDb(db);

    const container = new ContainerBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Kick effectué`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`Utilisateur : <@${target.id}> (\`${target.username}\`)\nRaison : ${raison}\nModérateur : <@${interaction.user.id}>`)
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
