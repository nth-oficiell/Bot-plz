const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const { payload, COLORS, settings, hasPerm } = require('./core');

const KEY = 'verify';
const DEFAULTS = { enabled: false, roleId: null, panelChannelId: null, panelMessageId: null };

function config(guildId) {
  return { ...DEFAULTS, ...(store.peek(guildId, KEY) || {}) };
}

function setConfig(guildId, patch) {
  const next = { ...config(guildId), ...patch };
  store.set(guildId, KEY, next);
  return next;
}

function renderPanel(guild) {
  const cfg = config(guild.id);
  const role = cfg.roleId ? guild.roles.cache.get(cfg.roleId) : null;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('verify_go').setLabel('Se vérifier').setEmoji('✅').setStyle(ButtonStyle.Secondary).setDisabled(!cfg.enabled || !role)
  );
  return payload({
    title: '✅ Vérification',
    body: cfg.enabled && role
      ? `Clique sur le bouton ci-dessous pour recevoir le rôle ${role}.`
      : "La vérification n'est pas encore activée. Un administrateur doit la configurer.",
    color: COLORS.gray,
    rows: [row],
    footer: `Vérification • ${guild.name}`
  });
}

async function onInteraction(interaction) {
  if (interaction.customId !== 'verify_go') return;
  const cfg = config(interaction.guildId);
  const role = cfg.roleId ? interaction.guild.roles.cache.get(cfg.roleId) : null;
  if (!cfg.enabled || !role) return interaction.reply(payload({ title: 'Vérification', body: "La vérification n'est pas activée.", color: COLORS.red, ephemeral: true }));
  if (!role.editable || role.managed) return interaction.reply(payload({ title: 'Vérification', body: 'Je ne peux pas attribuer ce rôle (permission ou position insuffisante).', color: COLORS.red, ephemeral: true }));
  const member = interaction.member;
  if (member.roles.cache.has(role.id)) return interaction.reply(payload({ title: 'Vérification', body: 'Tu es déjà vérifié.', color: COLORS.blue, ephemeral: true }));
  try {
    await member.roles.add(role, 'Vérification');
  } catch {
    return interaction.reply(payload({ title: 'Vérification', body: 'Impossible de te donner le rôle.', color: COLORS.red, ephemeral: true }));
  }
  return interaction.reply(payload({ title: 'Vérifié', body: `Tu as reçu le rôle ${role}.`, color: COLORS.green, ephemeral: true }));
}

module.exports = { KEY, DEFAULTS, config, setConfig, renderPanel, onInteraction, canManage: (member, user) => hasPerm(member, user, [P.ManageRoles]) || settings.isOwner(user) || settings.isBuyer(user) };
