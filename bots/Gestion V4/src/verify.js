const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const { hasPerm } = require('./core');
const { fiche, note, quiet, btn, buttons } = require('./kit');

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
  return fiche({
    title: 'Vérification',
    parts: [cfg.enabled && role ? `Clique sur le bouton pour recevoir le rôle ${role}.` : 'La vérification n’est pas activée pour le moment.'],
    rows: [buttons(btn('verify_go', 'Se vérifier', !cfg.enabled || !role))],
  });
}

async function onInteraction(interaction) {
  if (interaction.customId !== 'verify_go') return;
  const cfg = config(interaction.guildId);
  const role = cfg.roleId ? interaction.guild.roles.cache.get(cfg.roleId) : null;
  const say = (text) => interaction.reply(quiet(note(text)));
  if (!cfg.enabled || !role) return say('La vérification est désactivée.');
  if (!role.editable || role.managed) return say('Je ne peux pas donner ce rôle : préviens un administrateur.');
  const member = interaction.member;
  if (member.roles.cache.has(role.id)) return say('Tu es déjà vérifié.');
  try {
    await member.roles.add(role, 'Vérification');
  } catch {
    return say('Je n’ai pas pu te donner le rôle : préviens un administrateur.');
  }
  return say(`C’est fait, tu as le rôle ${role}.`);
}

module.exports = { KEY, DEFAULTS, config, setConfig, renderPanel, onInteraction, canManage: (member, user) => hasPerm(member, user, [P.ManageRoles]) };
