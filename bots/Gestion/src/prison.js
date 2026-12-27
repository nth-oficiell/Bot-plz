const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  ChannelType, PermissionFlagsBits, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags,
} = require('discord.js');
const store = require('./store');
const ensemble = require('./ensemble');
const botconfig = require('./botconfig');
const owners = require('./owners');
const buyers = require('./buyers');
const { td, sep, V2, ephemeral, ContainerBuilder } = require('./ui');

const KEY = 'prison';
const PRISONERS_KEY = 'prisoners';
const DEFAULTS = { enabled: false, dmEnabled: true, jailChannelId: null, roleId: null, logChannelId: null };
const NO_MENTIONS = { parse: [] };
const DM_GIF = 'https://cdn.discordapp.com/attachments/1578892083337371791/1583908655483588729/DE830C9B-6A91-4CF8-A037-659B5A510D0E.gif?ex=6b281963&is=6b26c7e3&hm=ee8cdb92b4cf0609b68c226586e6d2a4c015087013d913cd23a6520f25b4a064&';

const settings = (guildId) => store.get(guildId, KEY, DEFAULTS);
const isAdmin = (member, userId) =>
  owners.isOwner(userId) || buyers.isBuyer(userId) || require('./permctx').isBypass() || !!member?.permissions?.has(PermissionFlagsBits.Administrator);
const canModerate = (member, userId) =>
  isAdmin(member, userId) || !!member?.permissions?.has(PermissionFlagsBits.ModerateMembers);

const plain = (content, ephemeralMsg = true) => ({
  components: [new ContainerBuilder().addTextDisplayComponents(td(content))],
  flags: V2 | (ephemeralMsg ? MessageFlags.Ephemeral : 0),
  allowedMentions: NO_MENTIONS,
});

function render(guild, userId) {
  const s = settings(guild.id);
  const id = (action) => `pr_${action}:${userId}`;
  const toggle = (action, on) => new ButtonBuilder().setCustomId(id(action)).setEmoji(on ? '✅' : '❌').setStyle(ButtonStyle.Secondary);
  const channelRow = (action, channelId) => {
    const m = new ChannelSelectMenuBuilder().setCustomId(id(action)).setPlaceholder('Fais un choix')
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1);
    if (channelId && guild.channels.cache.has(channelId)) m.setDefaultChannels(channelId);
    return new ActionRowBuilder().addComponents(m);
  };
  const roleMenu = new RoleSelectMenuBuilder().setCustomId(id('role')).setPlaceholder('Fais un choix').setMinValues(0).setMaxValues(1);
  if (s.roleId && guild.roles.cache.has(s.roleId)) roleMenu.setDefaultRoles(s.roleId);
  const ready = !!(s.jailChannelId && s.roleId);

  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## ⛔ Paramètres du système de prison'))
    .addSeparatorComponents(sep())
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('**Statut de la prison**'))
      .setButtonAccessory(toggle('toggle', s.enabled)))
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('**MP envoyés aux prisonniers**'))
      .setButtonAccessory(toggle('dm', s.dmEnabled)))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Salon de prison**'))
    .addActionRowComponents(channelRow('jail', s.jailChannelId))
    .addTextDisplayComponents(td('**Rôle prisonnier**'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(roleMenu))
    .addTextDisplayComponents(td('**Salon de logs**'))
    .addActionRowComponents(channelRow('logs', s.logChannelId))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('sync')).setLabel('Synchroniser le rôle').setStyle(ButtonStyle.Secondary).setDisabled(!ready),
      new ButtonBuilder().setCustomId(id('unsync')).setLabel('Désynchroniser le rôle').setStyle(ButtonStyle.Secondary).setDisabled(!s.roleId),
    ));
  return { components: [c], flags: V2 };
}

async function open(message) {
  if (!isAdmin(message.member, message.author.id)) return;
  return message.channel.send(render(message.guild, message.author.id)).catch((e) => console.error('[+prison]', e));
}

// Cache le salon pour le rôle prisonnier partout, sauf dans le salon de prison
async function syncRole(guild, s) {
  const role = guild.roles.cache.get(s.roleId);
  if (!role) throw new Error('Rôle prisonnier introuvable.');
  const channels = await guild.channels.fetch();
  let hidden = 0;
  await ensemble([...channels.values()].filter((ch) => ch && !ch.isThread() && ch.permissionOverwrites && ch.manageable), async (ch) => {
    try {
      if (ch.id === s.jailChannelId) {
        await ch.permissionOverwrites.edit(role, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }, { reason: 'Prison : salon de prison' });
      } else {
        await ch.permissionOverwrites.edit(role, { ViewChannel: false }, { reason: 'Prison : synchronisation du rôle prisonnier' });
        hidden++;
      }
    } catch (e) { console.error('[prison sync]', ch.id, e.message); }
  });
  return { role, hidden };
}

async function unsyncRole(guild, s) {
  const role = guild.roles.cache.get(s.roleId);
  if (!role) throw new Error('Rôle prisonnier introuvable.');
  const channels = await guild.channels.fetch();
  let restored = 0;
  await ensemble([...channels.values()].filter((ch) => ch && !ch.isThread() && ch.permissionOverwrites?.cache.has(role.id) && ch.manageable), async (ch) => {
    try { await ch.permissionOverwrites.delete(role, 'Prison : désynchronisation du rôle prisonnier'); restored++; }
    catch (e) { console.error('[prison unsync]', ch.id, e.message); }
  });
  return { role, restored };
}

async function onInteraction(interaction) {
  const [head, ownerId] = interaction.customId.split(':');
  const action = head.slice(3);
  if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  const guild = interaction.guild;
  const s = settings(guild.id);
  const refresh = () => interaction.update(render(guild, ownerId));

  if (interaction.isButton()) {
    if (action === 'toggle') { s.enabled = !s.enabled; store.save(); return refresh(); }
    if (action === 'dm') { s.dmEnabled = !s.dmEnabled; store.save(); return refresh(); }
    if (action === 'sync' || action === 'unsync') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        if (action === 'sync') {
          const { role, hidden } = await syncRole(guild, s);
          return interaction.editReply(plain(`**${hidden}** salons ont été cachés pour le rôle ${role}.`));
        }
        const { role, restored } = await unsyncRole(guild, s);
        return interaction.editReply(plain(`**${restored}** salons ont été restaurés pour le rôle ${role}.`));
      } catch (e) {
        return interaction.editReply(plain(`Erreur : ${e.message}`));
      }
    }
    return;
  }

  if (interaction.isChannelSelectMenu()) {
    const ch = interaction.channels.first() || null;
    if (action === 'jail') s.jailChannelId = ch?.id || null;
    else if (action === 'logs') s.logChannelId = ch?.id || null;
    else return;
    store.save();
    return refresh();
  }

  if (interaction.isRoleSelectMenu() && action === 'role') {
    const role = interaction.roles.first() || null;
    if (role) {
      if (role.id === guild.id || role.managed) return interaction.reply(ephemeral('Ce rôle ne peut pas être attribué par le bot.'));
      if (!role.editable) return interaction.reply(ephemeral('Ce rôle est au-dessus de mon rôle le plus haut : je ne peux pas l\'attribuer.'));
    }
    s.roleId = role?.id || null;
    store.save();
    return refresh();
  }
}

function checkReady(guild) {
  const s = settings(guild.id);
  if (!s.enabled) return { error: 'Le système de prison est désactivé. Active-le avec `+prison`.' };
  if (!s.jailChannelId || !s.roleId) return { error: 'Configure le salon de prison et le rôle prisonnier avec `+prison`.' };
  const role = guild.roles.cache.get(s.roleId);
  if (!role) return { error: 'Le rôle prisonnier est introuvable : reconfigure-le avec `+prison`.' };
  if (!role.editable) return { error: 'Le rôle prisonnier est au-dessus de mon rôle le plus haut : je ne peux pas l\'attribuer.' };
  return { s, role };
}

async function resolveTarget(message, args) {
  const raw = args[0];
  const id = raw?.match(/^<@!?(\d+)>$/)?.[1] || (/^\d{17,20}$/.test(raw || '') ? raw : null);
  if (!id) return null;
  return message.guild.members.fetch(id).catch(() => null);
}

function logPayload(text) {
  return { components: [new ContainerBuilder().addTextDisplayComponents(td(text))], flags: V2, allowedMentions: NO_MENTIONS };
}

async function sendLog(guild, s, text) {
  if (!s.logChannelId) return;
  const ch = guild.channels.cache.get(s.logChannelId) || await guild.channels.fetch(s.logChannelId).catch(() => null);
  if (ch?.isTextBased()) await ch.send(logPayload(text)).catch(() => {});
}

async function jail(message, args) {
  if (!canModerate(message.member, message.author.id)) return;
  const guild = message.guild;
  const state = checkReady(guild);
  if (state.error) return message.channel.send(plain(require('./owner').withPrefix(state.error, message.guild.id), false)).catch(() => {});
  const { s, role } = state;

  const target = await resolveTarget(message, args);
  if (!target) return message.channel.send(plain(require('./owner').withPrefix('Utilisation : `+jail <@membre>`', message.guild.id), false)).catch(() => {});
  if (target.id === message.author.id) return message.channel.send(plain('Tu ne peux pas t\'emprisonner toi-même.', false)).catch(() => {});
  if (target.id === message.client.user.id || target.id === guild.ownerId) return message.channel.send(plain('Impossible d\'emprisonner ce membre.', false)).catch(() => {});
  if (target.roles.cache.has(role.id)) return message.channel.send(plain(`${target} est déjà en prison.`, false)).catch(() => {});
  if (!target.manageable) return message.channel.send(plain('Ce membre a un rôle supérieur ou égal au mien : je ne peux pas l\'emprisonner.', false)).catch(() => {});
  if (!isAdmin(message.member, message.author.id) && target.roles.highest.position >= message.member.roles.highest.position) {
    return message.channel.send(plain('Ce membre a un rôle supérieur ou égal au tien.', false)).catch(() => {});
  }

  // Sauvegarde puis retire les autres rôles pour que seul le salon de prison reste visible
  const previous = target.roles.cache.filter((r) => r.id !== guild.id && !r.managed && r.editable).map((r) => r.id);
  const prisoners = store.get(guild.id, PRISONERS_KEY, {});
  prisoners[target.id] = previous;
  store.set(guild.id, PRISONERS_KEY, prisoners);
  try {
    await target.roles.set([...target.roles.cache.filter((r) => r.managed).map((r) => r.id), role.id], `Prison : ${message.author.tag}`);
  } catch (e) {
    delete prisoners[target.id];
    store.set(guild.id, PRISONERS_KEY, prisoners);
    return message.channel.send(plain('Impossible d\'emprisonner ce membre : il me manque une permission.', false)).catch(() => {});
  }

  const msg = {
    components: [
      td(`${target} a été **emprisonné**`),
      new ContainerBuilder().addTextDisplayComponents(td(`${message.author} a **emprisonné** ${target}`)),
    ],
    flags: V2,
    allowedMentions: NO_MENTIONS,
  };
  await message.channel.send(msg).catch((e) => console.error('[+jail]', e));

  if (s.dmEnabled) {
    const dm = new ContainerBuilder()
      .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(botconfig.get().helpGif || DM_GIF)))
      .addTextDisplayComponents(td(`Vous avez été emprisonné par ${message.author}`));
    await target.send({ components: [dm], flags: V2 }).catch(() => {});
  }
  await sendLog(guild, s, `${message.author} a **emprisonné** ${target}`);
}

async function unjail(message, args) {
  if (!canModerate(message.member, message.author.id)) return;
  const guild = message.guild;
  const state = checkReady(guild);
  if (state.error) return message.channel.send(plain(require('./owner').withPrefix(state.error, message.guild.id), false)).catch(() => {});
  const { s, role } = state;

  const target = await resolveTarget(message, args);
  if (!target) return message.channel.send(plain(require('./owner').withPrefix('Utilisation : `+unjail <@membre>`', message.guild.id), false)).catch(() => {});
  if (!target.roles.cache.has(role.id)) return message.channel.send(plain(`${target} n'est pas en prison.`, false)).catch(() => {});

  const prisoners = store.get(guild.id, PRISONERS_KEY, {});
  const saved = (prisoners[target.id] || []).filter((id) => guild.roles.cache.get(id)?.editable);
  const keep = target.roles.cache.filter((r) => r.id !== role.id).map((r) => r.id);
  try {
    await target.roles.set([...new Set([...keep, ...saved])], `Libéré par ${message.author.tag}`);
  } catch (e) {
    return message.channel.send(plain('Impossible de libérer ce membre : il me manque une permission.', false)).catch(() => {});
  }
  delete prisoners[target.id];
  store.set(guild.id, PRISONERS_KEY, prisoners);

  await message.channel.send({
    components: [
      td(`${target} a été **libéré**`),
      new ContainerBuilder().addTextDisplayComponents(td(`${message.author} a **libéré** ${target}`)),
    ],
    flags: V2,
    allowedMentions: NO_MENTIONS,
  }).catch((e) => console.error('[+unjail]', e));
  await sendLog(guild, s, `${message.author} a **libéré** ${target}`);
}

module.exports = { open, jail, unjail, onInteraction, render };
