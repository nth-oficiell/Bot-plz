const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');
const panel = require('../utils/panel.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Appliquer un warn configuré à un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison du warn').setMaxLength(500).setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply(error('Permission insuffisante.', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    const raison = (interaction.options.getString('raison') || 'Aucune raison fournie.').slice(0, 500);

    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));
    if (await panel.refuse(interaction, target)) return;

    const db = getDb();
    if (!db.sanctions) db.sanctions = {};
    if (!db.sanctions[target.id]) db.sanctions[target.id] = [];

    const warn = {
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      type: 'Warn',
      reason: raison,
      moderator: interaction.user.id,
      date: new Date().toLocaleDateString('fr-FR'),
    };
    db.sanctions[target.id].push(warn);
    saveDb(db);

    await interaction.reply(card({
      title: 'Warn appliqué',
      thumb: imageOf(target),
      color: GREEN,
      body: [`**Utilisateur :** <@${target.id}>\n**Raison :** ${raison}`, `**Modérateur :** <@${interaction.user.id}>`],
    }, { notify: target.id }));
    await panel.after(interaction, target, { type: 'Warn', reason: raison });
  }
};
