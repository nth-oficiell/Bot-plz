const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { card, error, imageOf } = require('../utils/ui.js');
const panel = require('../utils/panel.js');

const LISTS = { sanction: ['sanctions', 'sanction'], avertissement: ['avertissements', 'avertissement'] };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('raison')
    .setDescription('Corriger la raison d\'une sanction ou d\'un avertissement.')
    .addUserOption(opt =>
      opt.setName('utilisateur').setDescription('Utilisateur cible').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('id').setDescription('ID de l\'utilisateur').setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('liste').setDescription('Sanction par défaut').setRequired(false)
        .addChoices({ name: 'Sanction', value: 'sanction' }, { name: 'Avertissement', value: 'avertissement' })
    )
    .addIntegerOption(opt =>
      opt.setName('numero').setDescription('Numéro dans la liste (vide = la dernière)').setMinValue(1).setRequired(false)
    )
    .addStringOption(opt =>
      opt.setName('raison').setDescription('Nouvelle raison').setMaxLength(500).setRequired(false)
    ),

  async execute(interaction) {
    const userPerm = getUserPerm(interaction.member);
    if (userPerm < 1) return interaction.reply(error('Permission insuffisante.', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));
    const reason = (interaction.options.getString('raison') || '').trim().slice(0, 500);
    if (!reason) return interaction.reply(error('Écris la nouvelle raison.', { ephemeral: true }));

    const [key, word] = LISTS[interaction.options.getString('liste')] || LISTS.sanction;
    const db = getDb();
    const list = db[key]?.[target.id] || [];
    if (!list.length) return interaction.reply(error(`<@${target.id}> n'a aucun${word === 'sanction' ? 'e' : ''} ${word}.`, { ephemeral: true }));
    const number = interaction.options.getInteger('numero') || list.length;
    const item = list[number - 1];
    if (!item) return interaction.reply(error(`Numéro invalide : la liste va de 1 à ${list.length}.`, { ephemeral: true }));
    // Chacun corrige ce qu'il a écrit. Pour celles des autres, la même permission que pour les supprimer.
    if (item.moderator !== interaction.user.id && userPerm < 7) {
      return interaction.reply(error('Tu peux corriger seulement tes propres raisons (Perm 7 pour celles des autres).', { ephemeral: true }));
    }

    const before = item.reason || 'Aucune raison';
    item.reason = reason;
    // Un avertissement est écrit dans les deux listes : l’autre copie suit.
    const twin = key === 'sanctions'
      ? item.avertId !== undefined && (db.avertissements?.[target.id] || []).find(a => String(a.id) === String(item.avertId))
      : item.id !== undefined && (db.sanctions?.[target.id] || []).find(s => String(s.avertId) === String(item.id));
    if (twin) twin.reason = reason;
    // Le mute en cours garde sa propre copie de la raison.
    if (key === 'sanctions' && number === list.length && db.mutes?.[target.id]?.reason === before) db.mutes[target.id].reason = reason;
    saveDb(db);

    const type = item.type || 'Avertissement';
    await interaction.reply(card({
      title: 'Raison corrigée',
      thumb: imageOf(target),
      body: [`**Utilisateur :** <@${target.id}>\n**${type} n°${number}** · ${item.date}`, `**Avant :** ${before}\n**Maintenant :** ${reason}`],
    }));
    await panel.log(interaction, target, { type: `Raison corrigée (${type})`, reason: `${reason}\n**Avant :** ${before}` });
  }
};
