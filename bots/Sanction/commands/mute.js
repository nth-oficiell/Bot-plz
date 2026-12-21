const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mute')
    .setDescription('Mute un utilisateur sans durée (permanent).')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison du mute').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 5) return interaction.reply({ content: 'Permission insuffisante (Perm 5).', ephemeral: true });

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    const raison = interaction.options.getString('raison') || 'Aucune raison fournie.';

    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply({ content: 'Sélectionne un membre ou fournis un ID valide.', ephemeral: true });

    const db = getDb();
    const muteRoleId = db.muteRole;
    if (!muteRoleId) return interaction.reply({ content: 'Aucun rôle mute configuré. Utilisez `/setmute` pour le configurer.', ephemeral: true });

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply({ content: 'Membre introuvable.', ephemeral: true });

    if (!member.roles.cache.has(muteRoleId)) {
      try {
        await member.roles.add(muteRoleId);
      } catch (e) {
        const why = e.code === 50013 ? 'le bot n\'a pas la permission Gérer les rôles ou son rôle est trop bas.' : (e.message || 'erreur Discord.');
        return interaction.reply({ content: `Impossible d'appliquer le mute : ${why}`, ephemeral: true });
      }
    }

    if (!db.mutes) db.mutes = {};
    db.mutes[target.id] = {
      userId: target.id,
      username: target.username,
      reason: raison,
      moderator: interaction.user.id,
      duration: 'permanent',
      date: new Date().toLocaleDateString('fr-FR'),
    };

    if (!db.sanctions) db.sanctions = {};
    if (!db.sanctions[target.id]) db.sanctions[target.id] = [];
    db.sanctions[target.id].push({ id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'Mute', reason: raison, moderator: interaction.user.id, date: db.mutes[target.id].date });

    saveDb(db);

    const container = new ContainerBuilder().setAccentColor(0x6366F1)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Mute appliqué`))
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `Utilisateur : <@${target.id}>\nRaison : ${raison}\nDurée : **Permanent**\nModérateur : <@${interaction.user.id}>`
        )
      );

    await interaction.reply({ components: [container], flags: 1 << 15 });
  }
};
