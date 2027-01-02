const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } = require('discord.js');
const store = require('./store');
const { fiche, menu, btn, buttons, channels } = require('./kit');
const { td, sep, V2, ephemeral, ContainerBuilder } = require('./ui');

const KEY = 'honeypot';
const DEFAULTS = { enabled: false, trapChannelId: null, logChannelId: null, sanction: 'ban' };
const TIMEOUT_MS = 24 * 60 * 60 * 1000;
const NO_MENTIONS = { parse: [] };
const settings = (guildId) => store.get(guildId, KEY, DEFAULTS);

const SANCTIONS = {
  ban: { label: 'Bannissement', word: 'banni', perm: PermissionFlagsBits.BanMembers, permName: 'Bannir des membres' },
  kick: { label: 'Expulsion', word: 'expulsé', perm: PermissionFlagsBits.KickMembers, permName: 'Expulser des membres' },
  mute: { label: 'Exclusion temporaire de 24 h', word: 'exclu pendant 24 h', perm: PermissionFlagsBits.ModerateMembers, permName: 'Exclure temporairement des membres' },
};

function problems(guild, s) {
  const out = [];
  const me = guild.members?.me;
  if (!me) return out;
  const sanction = SANCTIONS[s.sanction];
  if (!me.permissions.has(sanction.perm)) out.push(`Il me manque la permission « ${sanction.permName} ».`);
  if (!me.permissions.has(PermissionFlagsBits.ManageMessages)) out.push('Il me manque la permission « Gérer les messages ».');
  return out;
}

function render(guild, userId) {
  const s = settings(guild.id);
  const id = (action) => `hp_${action}:${userId}`;
  const salon = (label, action, channelId, hint) => ({
    text: `**${label} :** ${guild.channels.cache.has(channelId) ? `<#${channelId}>` : '*à choisir*'}\n-# ${hint}`,
    rows: [channels(id(action), `Choisir le ${label.toLowerCase()}`, guild.channels.cache.has(channelId) ? channelId : null, { types: [ChannelType.GuildText, ChannelType.GuildAnnouncement] })],
  });
  const list = problems(guild, s);
  return fiche({
    title: 'Salon piège',
    parts: [
      {
        text: `**État :** ${s.enabled ? 'activé' : 'désactivé'}\n-# Qui écrit dans le salon piège est sanctionné tout de suite.`,
        side: btn(id('toggle'), s.enabled ? 'Désactiver' : 'Activer'),
      },
      salon('Salon piège', 'trap', s.trapChannelId, 'Personne ne devrait y écrire'),
      salon('Salon des logs', 'logs', s.logChannelId, 'Chaque sanction y est notée'),
      { text: '**Sanction**', rows: [menu(id('sanction'), 'Sanction', Object.entries(SANCTIONS).map(([value, v]) => [value, v.label]), s.sanction)] },
      list.length && `**Problème détecté**\n${list.map((p) => `- ${p}`).join('\n')}`,
    ],
    rows: [buttons(btn(id('reset'), 'Remettre à zéro'))],
  });
}

const open = (message) => message.channel.send(render(message.guild, message.author.id)).catch((e) => console.error(e));

function logPayload(userId, sanction, text, extra) {
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## Salon piège'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`<@${userId}> ${extra || `a été **${SANCTIONS[sanction].word}** pour avoir écrit dans le salon piège.`}`))
    .addTextDisplayComponents(td(`**Message détecté**\n${text}\n-# <t:${Math.floor(Date.now() / 1000)}:f>`));
  if (!extra && sanction !== 'kick') {
    const unban = sanction === 'ban';
    c.addSeparatorComponents(sep()).addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`hp_${unban ? 'unban' : 'unmute'}:${userId}`)
        .setLabel(unban ? 'Débannir' : 'Retirer l’exclusion').setStyle(ButtonStyle.Danger),
    ));
  }
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td('-# © Glow Bots'));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

async function onMessage(message) {
  const s = store.peek(message.guild.id, KEY);
  if (!s || !s.enabled || s.trapChannelId !== message.channelId) return;

  const guild = message.guild;
  if (message.author.id === guild.ownerId) return;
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
      : logPayload(message.author.id, s.sanction, text, 'a écrit dans le salon piège, mais je n’ai pas pu appliquer la sanction (permission manquante ou rôle trop haut).');
    await logChannel.send(payload).catch((e) => console.error(`[honeypot] log impossible : ${e.message}`));
  }
}

async function onUnsanction(interaction, action, targetId) {
  const perm = action === 'unban' ? PermissionFlagsBits.BanMembers : PermissionFlagsBits.ModerateMembers;
  const allowed = !!interaction.member?.permissions?.has(perm);
  if (!allowed) return interaction.reply(ephemeral('Tu n’as pas la permission d’utiliser ce bouton.'));

  const reason = `Honeypot : annulé par ${interaction.user.tag}`;
  try {
    if (action === 'unban') await interaction.guild.members.unban(targetId, reason);
    else {
      const member = await interaction.guild.members.fetch(targetId);
      await member.timeout(null, reason);
    }
  } catch {
    return interaction.reply(ephemeral(action === 'unban' ? 'Cette personne n’est pas bannie, ou je ne peux pas la débannir.' : 'Je n’ai pas pu retirer l’exclusion.'));
  }

  const [container] = interaction.message.components;
  const raw = container.toJSON();
  // Le bouton desactive reste dans le container (message Components V2).
  raw.components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`hp_done:${targetId}`).setLabel(action === 'unban' ? 'Débanni' : 'Exclusion retirée')
      .setStyle(ButtonStyle.Secondary).setDisabled(true),
  ).toJSON());
  return interaction.update({ components: [raw], flags: V2, allowedMentions: NO_MENTIONS });
}

async function onInteraction(interaction) {
  const [head, ownerId] = interaction.customId.split(':');
  const action = head.slice(3);
  if (action === 'unban' || action === 'unmute') return onUnsanction(interaction, action, ownerId);
  if (action === 'done') return;
  if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t’appartient pas.'));

  const guild = interaction.guild;
  const s = settings(guild.id);
  const refresh = () => interaction.update(render(guild, ownerId));

  if (interaction.isButton()) {
    if (action === 'toggle') {
      if (!s.enabled && !s.trapChannelId) return interaction.reply(ephemeral('Choisis d’abord le salon piège.'));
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
