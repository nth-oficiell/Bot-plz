// Panneau +panel du bot Raid : règle tout ce que fait la simulation.
// Message en Components V2 (composants bruts, comme les autres panneaux Glow Bots) et formulaires (modals).
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, PermissionFlagsBits } = require('discord.js');
const botconfig = require('./botconfig');
const settings = require('./settings');

const FLAGS_V2 = 1 << 15;
const FLAGS_EPHEMERAL = 64;
const ACCENT = 0xed4245;

const tb = content => ({ type: 10, content: String(content) });
const sep = () => ({ type: 14, divider: true, spacing: 1 });
const row = (...components) => ({ type: 1, components });
const button = (customId, label, style = 2) => ({ type: 2, style, custom_id: customId, label });

function select() {
  const s = settings.get();
  return {
    type: 3,
    custom_id: 'raid:toggle',
    placeholder: 'Activer / désactiver une commande',
    min_values: 1,
    max_values: 1,
    options: settings.COMMANDS.map(cmd => ({
      label: cmd,
      value: cmd,
      description: s.enabled[cmd] ? 'Activée — sélectionne pour désactiver' : 'Désactivée — sélectionne pour activer',
    })),
  };
}

// Message du panneau (+panel) : etat actuel + boutons + menu des commandes.
function panelPayload() {
  const s = settings.get();
  const states = settings.COMMANDS.map(cmd => `${s.enabled[cmd] ? '✅' : '❌'} \`${cmd}\``).join(' · ');
  const lines = [
    '## 🎛️ Bot Raid · Panneau de simulation',
    "Règle tout ce que fait le bot. Tout reste **faux** : rien n'est supprimé, banni ou envoyé sur le serveur.",
    '',
    `**Salons créés :** \`${s.channels}\` · **Messages par salon :** \`${s.messages}\``,
    `**Membres simulés :** ${s.members > 0 ? `\`${s.members}\`` : '*réel*'} · **Rôles simulés :** ${s.roles > 0 ? `\`${s.roles}\`` : '*réel*'}`,
    `**Message de spam :** « ${s.spamText} »`,
    `**Nom du serveur :** « ${s.serverName} » · **Pseudo :** « ${s.nick} »`,
    '',
    `**Commandes :** ${states}`,
  ];
  const blocks = [
    tb(lines.join('\n')),
    sep(),
    row(
      button('raid:edit:nums', 'Nombres', 1),
      button('raid:edit:texts', 'Textes', 1),
      button('raid:reset', 'Réinitialiser', 4),
    ),
    row(select()),
    tb('-# Bot Raid · simulation — aucune action réelle.'),
  ];
  return {
    components: [{ type: 17, accent_color: ACCENT, components: blocks }],
    flags: FLAGS_V2,
    allowedMentions: { parse: [] },
  };
}

function input(customId, label, value, maxLength) {
  return new TextInputBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(TextInputStyle.Short)
    .setMaxLength(maxLength)
    .setValue(String(value))
    .setRequired(true);
}

function numsModal() {
  const s = settings.get();
  const modal = new ModalBuilder().setCustomId('raid:modal:nums').setTitle('Nombres simulés');
  modal.addComponents(
    new ActionRowBuilder().addComponents(input('channels', 'Salons créés (0 à 500)', s.channels, 4)),
    new ActionRowBuilder().addComponents(input('messages', 'Messages par salon (0 à 200)', s.messages, 4)),
    new ActionRowBuilder().addComponents(input('members', 'Membres simulés (0 = réel)', s.members, 8)),
    new ActionRowBuilder().addComponents(input('roles', 'Rôles simulés (0 = réel)', s.roles, 4)),
  );
  return modal;
}

function textsModal() {
  const s = settings.get();
  const modal = new ModalBuilder().setCustomId('raid:modal:texts').setTitle('Textes par défaut');
  modal.addComponents(
    new ActionRowBuilder().addComponents(input('spamText', 'Message de spam par défaut', s.spamText, 100)),
    new ActionRowBuilder().addComponents(input('serverName', 'Nom du serveur par défaut', s.serverName, 80)),
    new ActionRowBuilder().addComponents(input('nick', 'Pseudo par défaut', s.nick, 50)),
  );
  return modal;
}

function canUse(interaction, cfg) {
  if (cfg.ownerId && interaction.user?.id === cfg.ownerId) return true;
  const perms = interaction.member?.permissions;
  return Boolean(perms?.has?.(PermissionFlagsBits.ManageGuild));
}

const DENIED = { content: 'Permission requise : **Gérer le serveur** (ou Administrateur).', flags: FLAGS_EPHEMERAL, allowedMentions: { parse: [] } };

function readInt(interaction, key) {
  const raw = String(interaction.fields.getTextInputValue(key) ?? '').trim();
  if (!/^-?\d+$/.test(raw)) return null;
  return Number(raw);
}

function checkLimits(patch) {
  for (const [key, [min, max]] of Object.entries(settings.LIMITS)) {
    if (patch[key] === undefined) continue;
    if (!Number.isInteger(patch[key])) return `**${key}** : nombre invalide.`;
    if (patch[key] < min || patch[key] > max) return `**${key}** : doit être entre ${min} et ${max}.`;
  }
  return null;
}

async function showUpdated(interaction, replyText) {
  try { await interaction.message?.edit?.(panelPayload()); } catch {}
  if (replyText) await interaction.reply({ content: replyText, flags: FLAGS_EPHEMERAL, allowedMentions: { parse: [] } }).catch(() => {});
}

async function refreshPanel(interaction) {
  try { await interaction.deferUpdate(); } catch {}
  try { await interaction.editReply(panelPayload()); } catch {}
}

// Traite les interactions du panneau. Retourne true si l'interaction vient du bot Raid.
async function onInteraction(interaction) {
  const id = String(interaction?.customId || '');
  if (!id.startsWith('raid:')) return false;
  const cfg = botconfig.get();
  if (!canUse(interaction, cfg)) {
    try {
      if (interaction.isRepliable?.()) {
        if (interaction.deferred || interaction.replied) await interaction.editReply({ content: DENIED.content, allowedMentions: { parse: [] } }).catch(() => {});
        else await interaction.reply(DENIED).catch(() => {});
      }
    } catch {}
    return true;
  }

  if (interaction.isButton?.()) {
    if (id === 'raid:edit:nums') {
      await interaction.showModal(numsModal()).catch(() => {});
      return true;
    }
    if (id === 'raid:edit:texts') {
      await interaction.showModal(textsModal()).catch(() => {});
      return true;
    }
    if (id === 'raid:reset') {
      settings.reset();
      await refreshPanel(interaction);
      return true;
    }
    return true;
  }

  if (interaction.isStringSelectMenu?.()) {
    if (id === 'raid:toggle') {
      const cmd = String(interaction.values?.[0] || '');
      if (cmd) settings.toggle(cmd);
      await refreshPanel(interaction);
    }
    return true;
  }

  if (interaction.isModalSubmit?.()) {
    if (id === 'raid:modal:nums') {
      const patch = {
        channels: readInt(interaction, 'channels'),
        messages: readInt(interaction, 'messages'),
        members: readInt(interaction, 'members'),
        roles: readInt(interaction, 'roles'),
      };
      const error = Object.values(patch).includes(null)
        ? 'Un des nombres est invalide.'
        : checkLimits(patch);
      if (error) {
        await interaction.reply({ content: error, flags: FLAGS_EPHEMERAL, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
      }
      settings.update(patch);
      await showUpdated(interaction, 'Nombres simulés enregistrés.');
      return true;
    }
    if (id === 'raid:modal:texts') {
      const patch = {
        spamText: interaction.fields.getTextInputValue('spamText'),
        serverName: interaction.fields.getTextInputValue('serverName'),
        nick: interaction.fields.getTextInputValue('nick'),
      };
      settings.update(patch);
      await showUpdated(interaction, 'Textes par défaut enregistrés.');
      return true;
    }
  }
  return true;
}

module.exports = { FLAGS_V2, ACCENT, panelPayload, numsModal, textsModal, canUse, onInteraction };
