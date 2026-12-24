const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');
const panel = require('../utils/panel.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('Retirer le mute rôle d\'un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 8) return interaction.reply(error('Permission insuffisante (Perm 8).', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));

    const db = getDb();
    const muteRoleId = db.muteRole;
    if (!muteRoleId) return interaction.reply(error('Aucun rôle mute configuré. Utilisez `/setmute` pour le configurer.', { ephemeral: true }));
    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply(error('Membre introuvable.', { ephemeral: true }));

    const hasRole = member.roles.cache.has(muteRoleId);
    if (!hasRole && !db.mutes?.[target.id]) {
      return interaction.reply(error('Ce membre n\'est pas mute.', { ephemeral: true }));
    }
    try {
      if (hasRole) await member.roles.remove(muteRoleId);
    } catch (e) {
      const why = e.code === 50013 ? 'le bot n\'a pas la permission Gérer les rôles ou son rôle est trop bas.' : (e.message || 'erreur Discord.');
      return interaction.reply(error(`Impossible de retirer le rôle mute : ${why}`, { ephemeral: true }));
    }
    if (db.mutes?.[target.id]) {
      delete db.mutes[target.id];
      saveDb(db);
    }

    await interaction.reply(card({
      title: 'Mute retiré',
      thumb: imageOf(target),
      color: GREEN,
      body: `**Utilisateur :** <@${target.id}>\n**Modérateur :** <@${interaction.user.id}>`,
    }, { notify: target.id }));
    await panel.after(interaction, target, { type: 'Mute retiré', reason: 'levé par un modérateur', quiet: true });
  }
};
