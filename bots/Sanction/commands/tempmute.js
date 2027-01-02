const { SlashCommandBuilder } = require('discord.js');
const { getUserPerm, getDb, saveDb } = require('../utils/db.js');
const { GREEN, card, error, imageOf } = require('../utils/ui.js');

function parseDuration(str) {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const val = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  return val * multipliers[unit];
}

function formatDuration(str) {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return str;
  const val = match[1];
  const labels = { s: 'seconde(s)', m: 'minute(s)', h: 'heure(s)', d: 'jour(s)' };
  return `${val} ${labels[match[2].toLowerCase()]}`;
}
const panel = require('../utils/panel.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tempmute')
    .setDescription('Appliquer un mute temporaire à un utilisateur.')
    .addStringOption(opt =>
      opt.setName('duree').setDescription('Durée (ex: 10m, 2h, 1d)').setRequired(true)
    )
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
    if (userPerm < 3) return interaction.reply(error('Permission insuffisante (Perm 3).', { ephemeral: true }));

    let target = interaction.options.getUser('utilisateur');
    const idInput = interaction.options.getString('id');
    const dureeStr = interaction.options.getString('duree');
    const raison = (interaction.options.getString('raison') || 'Aucune raison fournie.').slice(0, 500);

    if (!target && idInput) target = await interaction.client.users.fetch(idInput).catch(() => null);
    if (!target) return interaction.reply(error('Sélectionne un membre ou fournis un ID valide.', { ephemeral: true }));
    if (await panel.refuse(interaction, target)) return;

    const durationMs = parseDuration(dureeStr);
    if (!durationMs) return interaction.reply(error('Durée invalide. Exemples : `10m`, `2h`, `1d`', { ephemeral: true }));

    const db = getDb();
    const muteRoleId = db.muteRole;
    if (!muteRoleId) return interaction.reply(error('Aucun rôle mute configuré.', { ephemeral: true }));

    const member = await interaction.guild.members.fetch(target.id).catch(() => null);
    if (!member) return interaction.reply(error('Membre introuvable.', { ephemeral: true }));

    if (!member.roles.cache.has(muteRoleId)) {
      try {
        await member.roles.add(muteRoleId);
      } catch (e) {
        const why = e.code === 50013 ? 'le bot n\'a pas la permission Gérer les rôles ou son rôle est trop bas.' : (e.message || 'erreur Discord.');
        return interaction.reply(error(`Impossible d'appliquer le mute : ${why}`, { ephemeral: true }));
      }
    }

    const expiresAt = Date.now() + durationMs;
    if (!db.mutes) db.mutes = {};
    db.mutes[target.id] = {
      userId: target.id,
      username: target.username,
      reason: raison,
      moderator: interaction.user.id,
      duration: formatDuration(dureeStr),
      expiresAt,
      date: new Date().toLocaleDateString('fr-FR'),
    };

    if (!db.sanctions) db.sanctions = {};
    if (!db.sanctions[target.id]) db.sanctions[target.id] = [];
    db.sanctions[target.id].push({
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      type: 'TempMute',
      reason: raison,
      moderator: interaction.user.id,
      date: db.mutes[target.id].date,
      duration: formatDuration(dureeStr),
    });
    saveDb(db);

    // setTimeout est limite a ~24,8 jours : au-dela, le balayage de ready.js libere le mute a l'expiration.
    const delay = Math.min(durationMs, 2147483647);
    const timer = setTimeout(async () => {
      const freshDb = getDb();
      const currentMute = freshDb.mutes?.[target.id];
      if (currentMute && currentMute.expiresAt && currentMute.expiresAt <= Date.now()) {
        const freshMember = await interaction.guild.members.fetch(target.id).catch(() => null);
        if (freshMember && muteRoleId) await freshMember.roles.remove(muteRoleId).catch(() => {});
        delete freshDb.mutes[target.id];
        saveDb(freshDb);
      }
    }, delay);
    timer.unref?.();

    await interaction.reply(card({
      title: 'Mute temporaire appliqué',
      thumb: imageOf(target),
      color: GREEN,
      body: [`**Utilisateur :** <@${target.id}>\n**Raison :** ${raison}\n**Durée :** ${formatDuration(dureeStr)}`, `**Modérateur :** <@${interaction.user.id}>`],
    }, { notify: target.id }));
    await panel.after(interaction, target, { type: 'TempMute', reason: raison, duration: formatDuration(dureeStr) });
  }
};
