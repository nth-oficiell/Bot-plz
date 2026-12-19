const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, ChannelSelectMenuBuilder, ChannelType,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, PermissionFlagsBits,
} = require('discord.js');
const store = require('./store');
const botconfig = require('./botconfig');
const { td, sep, V2, GRAY, ephemeral, ContainerBuilder } = require('./ui');

const KEY = 'honeypot';
const DEFAULTS = { enabled: false, trapChannelId: null, logChannelId: null, sanction: 'ban' };
const TIMEOUT_MS = 24 * 60 * 60 * 1000;
const NO_MENTIONS = { parse: [] };
const settings = (guildId) => store.get(guildId, KEY, DEFAULTS);

const SANCTIONS = {
  ban: { label: 'Bannissement', word: 'ban', perm: PermissionFlagsBits.BanMembers, permName: 'Bannir des membres' },
  kick: { label: 'Expulsion', word: 'kick', perm: PermissionFlagsBits.KickMembers, permName: 'Expulser des membres' },
  mute: { label: 'Exclusion temporaire (24h)', word: 'mute', perm: PermissionFlagsBits.ModerateMembers, permName: 'Exclure temporairement des membres' },
};

function problems(guild, s) {
  const out = [];
  const me = guild.members?.me;
  if (!me) return out;
  const sanction = SANCTIONS[s.sanction];
  if (!me.permissions.has(sanction.perm)) out.push(`Le bot n'a pas la permission « ${sanction.permName} ».`);
  if (!me.permissions.has(PermissionFlagsBits.ManageMessages)) out.push('Le bot n\'a pas la permission « Gérer les messages ».');
  return out;
}

function render(guild, userId) {
  const s = settings(guild.id);
  const id = (action) => `hp_${action}:${userId}`;
  const channelRow = (action, channelId, placeholder = 'Fais un choix') => {
    const m = new ChannelSelectMenuBuilder().setCustomId(id(action)).setPlaceholder(placeholder)
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1);
    if (channelId && guild.channels.cache.has(channelId)) m.setDefaultChannels(channelId);
    return new ActionRowBuilder().addComponents(m);
  };

  const sanctionMenu = new StringSelectMenuBuilder().setCustomId(id('sanction')).setPlaceholder('Fais un choix').addOptions(
    Object.entries(SANCTIONS).map(([value, v]) =>
      new StringSelectMenuOptionBuilder().setLabel(v.label).setValue(value).setDefault(s.sanction === value)),
  );

  const c = new ContainerBuilder().setAccentColor(GRAY)
    .addTextDisplayComponents(td('## 🍯 Paramètres du système de honeypot'))
    .addSeparatorComponents(sep())
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('**Statut du honeypot**\n-# Si activé, tout message envoyé dans le salon piège déclenche une sanction automatique'))
      .setButtonAccessory(new ButtonBuilder().setCustomId(id('toggle')).setEmoji(s.enabled ? '✅' : '❌')
        .setLabel(s.enabled ? 'Activé' : 'Désactivé').setStyle(ButtonStyle.Secondary)))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Salon piège**\n-# Le salon dans lequel personne ne devrait écrire'))
    .addActionRowComponents(channelRow('trap', s.trapChannelId))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Salon des logs**'))
    .addActionRowComponents(channelRow('logs', s.logChannelId))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Sanction**'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(sanctionMenu))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('reset')).setLabel('Réinitialiser les paramètres').setEmoji('♻️').setStyle(ButtonStyle.Secondary),
    ));

  const list = problems(guild, s);
  if (list.length) c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`**Problème détecté**\n${list.map((p) => `- ${p}`).join('\n')}`));
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td('-# NexStudio • Gestion V4'));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

const open = (message) => message.channel.send(render(message.guild, message.author.id)).catch((e) => console.error(e));

function logPayload(userId, sanction, text, extra) {
  const c = new ContainerBuilder().setAccentColor(GRAY)
    .addTextDisplayComponents(td('## 🍯 Honeypot'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`<@${userId}> ${extra || `a été **${SANCTIONS[sanction].word}** pour avoir \`écrit dans le salon piège\``}`))
    .addTextDisplayComponents(td(`**Message détecté**\n${text}`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# NexStudio • Gestion V4'));
  const components = [c];
  if (!extra && sanction !== 'kick') {
    const unban = sanction === 'ban';
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`hp_${unban ? 'unban' : 'unmute'}:${userId}`)
        .setLabel(unban ? 'Débannir l\'utilisateur' : 'Retirer l\'exclusion').setStyle(ButtonStyle.Secondary),
    ));
  }
  return { components, flags: V2, allowedMentions: NO_MENTIONS };
}

async function onMessage(message) {
  const s = store.peek(message.guild.id, KEY);
  if (!s || !s.enabled || s.trapChannelId !== message.channelId) return;

  const guild = message.guild;
  if (message.author.id === guild.ownerId || message.author.id === botconfig.get().ownerId) return;
  const member = message.member || await guild.members.fetch(message.author.id).catch(() => null);

  let text = message.content?.trim() || '';
  const extras = [];
  if (message.attachments.size) extras.push(`${message.attachments.size} pièce(s) jointe(s)`);
  if (message.stickers.size) extras.push(`${message.stickers.size} sticker(s)`);
  if (!text) text = extras.length ? `*${extras.join(', ')}*` : '*Aucun texte*';
  else if (extras.length) text += `\n*${extras.join(', ')}*`;
  text = text.length > 1000 ? text.slice(0, 999) + '…' : text;

  const reason = 'Honeypot : message envoyé dans le salon piège';
  let done = true;
  try {
    if (!member) throw new Error('membre introuvable');
    if (s.sanction === 'ban') await guild.members.ban(member.id, { reason });
    else if (s.sanction === 'kick') await member.kick(reason);
    else await member.timeout(TIMEOUT_MS, reason);
    await message.delete().catch(() => {});
  } catch (e) {
    done = false;
    console.error(`[honeypot] sanction impossible sur ${message.author.tag} : ${e.message}`);
    await message.delete().catch(() => {});
  }

  const logChannel = s.logChannelId && guild.channels.cache.get(s.logChannelId);
  if (logChannel?.isTextBased()) {
    const payload = done
      ? logPayload(message.author.id, s.sanction, text)
      : logPayload(message.author.id, s.sanction, text, 'n\'a pas pu être sanctionné (permissions insuffisantes ou rôle trop haut) alors qu\'il a écrit dans le salon piège');
    await logChannel.send(payload).catch((e) => console.error(`[honeypot] log impossible : ${e.message}`));
  }
}

async function onUnsanction(interaction, action, targetId) {
  const perm = action === 'unban' ? PermissionFlagsBits.BanMembers : PermissionFlagsBits.ModerateMembers;
  const allowed = interaction.member?.permissions?.has(perm) || interaction.user.id === botconfig.get().ownerId;
  if (!allowed) return interaction.reply(ephemeral('Tu n\'as pas la permission d\'utiliser ce bouton.'));

  const reason = `Honeypot : annulé par ${interaction.user.tag}`;
  try {
    if (action === 'unban') await interaction.guild.members.unban(targetId, reason);
    else {
      const member = await interaction.guild.members.fetch(targetId);
      await member.timeout(null, reason);
    }
  } catch {
    return interaction.reply(ephemeral(action === 'unban' ? 'Cet utilisateur n\'est pas banni (ou je ne peux pas le débannir).' : 'Impossible de retirer l\'exclusion de cet utilisateur.'));
  }

  const [container] = interaction.message.components;
  const done = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hp_done:${targetId}`).setLabel(action === 'unban' ? 'Utilisateur débanni' : 'Exclusion retirée')
      .setStyle(ButtonStyle.Secondary).setDisabled(true),
  );
  return interaction.update({ components: [container.toJSON(), done.toJSON()], flags: V2, allowedMentions: NO_MENTIONS });
}

async function onInteraction(interaction) {
  const [head, ownerId] = interaction.customId.split(':');
  const action = head.slice(3);
  if (action === 'unban' || action === 'unmute') return onUnsanction(interaction, action, ownerId);
  if (action === 'done') return;
  if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));

  const guild = interaction.guild;
  const s = settings(guild.id);
  const refresh = () => interaction.update(render(guild, ownerId));

  if (interaction.isButton()) {
    if (action === 'toggle') {
      if (!s.enabled && !s.trapChannelId) return interaction.reply(ephemeral('Choisis d\'abord le salon piège.'));
      s.enabled = !s.enabled;
    } else if (action === 'reset') Object.assign(s, structuredClone(DEFAULTS));
    else return;
    store.save();
    return refresh();
  }

  if (interaction.isChannelSelectMenu()) {
    const channelId = interaction.values[0] || null;
    if (action === 'trap') {
      if (channelId && channelId === s.logChannelId) return interaction.reply(ephemeral('Le salon piège ne peut pas être le salon des logs.'));
      s.trapChannelId = channelId;
      if (!channelId) s.enabled = false;
    } else if (action === 'logs') {
      if (channelId && channelId === s.trapChannelId) return interaction.reply(ephemeral('Le salon des logs ne peut pas être le salon piège.'));
      s.logChannelId = channelId;
    } else return;
    store.save();
    return refresh();
  }

  if (interaction.isStringSelectMenu() && action === 'sanction') {
    const v = interaction.values[0];
    if (!SANCTIONS[v]) return;
    s.sanction = v;
    store.save();
    return refresh();
  }
}

async function openInteraction(interaction) {
  await interaction.reply(render(interaction.guild, interaction.user.id));
}

module.exports = { open, openInteraction, render, onMessage, onInteraction };
