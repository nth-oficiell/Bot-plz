const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');
const panel = require('../utils/panel.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('avert')
    .setDescription('Ajouter un avertissement à un utilisateur.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Raison de l\'avertissement').setMaxLength(500).setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 2) return interaction.reply(error('Permission insuffisante (Perm 2).', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    const raison = (interaction.options.getString('raison') || 'Aucune raison fournie.').slice(0, 500);

    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));
    if (await panel.refuse(interaction, target)) return;

    const db = getDb();
    if (!db.avertissements) db.avertissements = {};
    if (!db.avertissements[target.id]) db.avertissements[target.id] = [];

    const avert = {
      id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      reason: raison,
      moderator: interaction.user.id,
      guildId: interaction.guildId,
      at: Date.now(),
      date: new Date().toLocaleDateString('fr-FR'),
    };
    db.avertissements[target.id].push(avert);

    if (!db.sanctions) db.sanctions = {};
    if (!db.sanctions[target.id]) db.sanctions[target.id] = [];
    db.sanctions[target.id].push({ id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, avertId: avert.id, type: 'Avertissement', reason: raison, moderator: interaction.user.id, date: avert.date });

    saveDb(db);

    const total = db.avertissements[target.id].length;

    await interaction.reply(card({
      title: 'Avertissement ajouté',
      thumb: imageOf(target),
      color: GREEN,
      body: [
        `**Utilisateur :** <@${target.id}>\n**Raison :** ${raison}`,
        `**Total des avertissements :** ${total}\n**Modérateur :** <@${interaction.user.id}>`,
      ],
    }, { notify: target.id }));
    await panel.after(interaction, target, { type: 'Avertissement', reason: raison });
  }
};
