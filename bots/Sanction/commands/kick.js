const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');
const panel = require('../utils/panel.js');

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
      opt.setName('raison').setDescription('Raison').setMaxLength(500).setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 8) return interaction.reply(error('Permission insuffisante (Perm 8).', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    const raison = (interaction.options.getString('raison') || 'Aucune raison fournie.').slice(0, 500);

    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));
    if (await panel.refuse(interaction, target)) return;

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply(error('Membre introuvable.', { ephemeral: true }));

    if (member.id === interaction.user.id || member.id === interaction.client.user.id) {
      return interaction.reply(error('Impossible d\'expulser cet utilisateur.', { ephemeral: true }));
    }
    if (!member.kickable) {
      return interaction.reply(error('Impossible d\'expulser ce membre : son rôle est plus haut que celui du bot ou c\'est le propriétaire du serveur.', { ephemeral: true }));
    }
    // Avant l'expulsion : après, le bot ne peut plus lui écrire.
    await panel.dm(interaction, target, { type: 'Kick', reason: raison });
    try {
      await member.kick(raison);
    } catch (e) {
      const why = e.code === 50013 ? 'le bot n\'a pas la permission d\'expulser des membres.' : (e.message || 'erreur Discord.');
      return interaction.reply(error(`Impossible d'expulser ce membre : ${why}`, { ephemeral: true }));
    }

    const db = getDb();
    if (!db.sanctions) db.sanctions = {};
    if (!db.sanctions[target.id]) db.sanctions[target.id] = [];
    db.sanctions[target.id].push({ id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, type: 'Kick', reason: raison, moderator: interaction.user.id, date: new Date().toLocaleDateString('fr-FR') });
    saveDb(db);

    await interaction.reply(card({
      title: 'Kick effectué',
      thumb: imageOf(target),
      color: GREEN,
      body: [`**Utilisateur :** <@${target.id}> (\`${target.username}\`)\n**Raison :** ${raison}`, `**Modérateur :** <@${interaction.user.id}>`],
    }, { notify: target.id }));
    await panel.after(interaction, target, { type: 'Kick', reason: raison }, { sent: true });
  }
};
