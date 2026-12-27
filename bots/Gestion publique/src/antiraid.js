const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, AuditLogEvent, PermissionFlagsBits: P, ChannelType,
} = require('discord.js');
const store = require('./store');
const botconfig = require('./botconfig');
const owners = require('./owners');
const buyers = require('./buyers');
const logs = require('./logs');
const { td, sep, V2, ephemeral, ContainerBuilder } = require('./ui');

const KEY = 'raid';
const DEFAULTS = { punition: 'derank', locked: false, whitelist: [], flags: {} };
const NO_MENTIONS = { parse: [] };
const settings = (guildId) => store.get(guildId, KEY, DEFAULTS);

// Protections du panneau (antilink est piloté par l'automod)
const FLAGS = [
  ['antibot', 'Antibot'],
  ['antiadmin', 'Antiadmin'],
  ['antiban', 'Antiban'],
  ['antichannelcreate', 'Antichannel create'],
  ['antichanneldelete', 'Antichannel delete'],
  ['antichannelupdate', 'Antichannel update'],
  ['antirolecreate', 'Antirole create'],
  ['antiroledelete', 'Antirole delete'],
  ['antiroleupdate', 'Antirole update'],
  ['antiupdate', 'Anti update'],
  ['antidown', 'Anti down'],
  ['antieveryone', 'Anti everyone'],
  ['antiwebhook', 'Anti webhook'],
];

const isOn = (guildId, key) => !!store.peek(guildId, KEY)?.flags?.[key];
function setFlag(guildId, key, value) {
  const s = settings(guildId);
  s.flags = { ...(s.flags || {}), [key]: !!value };
  store.save();
}
function setFlags(guildId, keys, value) { for (const k of keys) setFlag(guildId, k, value); }

function antilinkMode(guildId) {
  const a = store.peek(guildId, 'automod') || {};
  return a.antilink ? 'all' : a.antiinvite ? 'invite' : 'off';
}
function setAntilink(guildId, mode) {
  const a = store.get(guildId, 'automod', { antilink: false, antiinvite: false });
  a.antilink = mode === 'all';
  a.antiinvite = mode === 'invite';
  store.save();
}

function isTrusted(guild, userId) {
  if (!userId) return false;
  if (userId === guild.client.user.id || userId === guild.ownerId) return true;
  if (owners.isOwner(userId) || buyers.isBuyer(userId)) return true;
  return !!store.peek(guild.id, KEY)?.whitelist?.includes(userId);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Retrouve l'auteur d'une action récente dans le journal d'audit
async function executorOf(guild, type, targetId) {
  if (!guild.members.me?.permissions.has(P.ViewAuditLog)) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const fetched = await guild.fetchAuditLogs({ type, limit: 6 }).catch(() => null);
    const entry = fetched?.entries.find((e) => Date.now() - e.createdTimestamp < 15000 && (!targetId || e.targetId === targetId));
    if (entry?.executorId) return entry;
    await wait(900);
  }
  return null;
}

async function raidLog(guild, text) {
  await logs.sendLog(guild, 'Antiraid', text, null, 'raidlog');
}

async function punish(guild, userId, reason) {
  if (!userId || isTrusted(guild, userId)) return;
  const s = settings(guild.id);
  const member = await guild.members.fetch(userId).catch(() => null);
  let result = s.punition;
  try {
    if (!member) {
      if (s.punition === 'ban') await guild.members.ban(userId, { reason: `Antiraid : ${reason}` });
      else result = 'aucune (membre absent)';
    } else if (!member.manageable && s.punition !== 'ban') {
      result = 'impossible (rôle trop haut)';
    } else if (s.punition === 'ban') {
      await guild.members.ban(userId, { reason: `Antiraid : ${reason}` });
    } else if (s.punition === 'kick') {
      await member.kick(`Antiraid : ${reason}`);
    } else {
      await member.roles.set(member.roles.cache.filter((r) => r.managed || require('./salonsroles').keptOnDerank(member.guild.id).includes(r.id)).map((r) => r.id), `Antiraid : ${reason}`);
    }
  } catch (e) {
    result = `échec (${e.message})`;
  }
  await raidLog(guild, `**Raison :** ${reason}\n**Auteur :** <@${userId}> (\`${userId}\`)\n**Punition :** ${result}`);
}

// ---------- Salons ----------
const channelProps = (c) => ({
  name: c.name, type: c.type, parent: c.parentId, position: c.rawPosition,
  topic: c.topic ?? undefined, nsfw: c.nsfw ?? undefined, rateLimitPerUser: c.rateLimitPerUser ?? undefined,
  bitrate: c.bitrate ?? undefined, userLimit: c.userLimit ?? undefined,
  permissionOverwrites: c.permissionOverwrites?.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })),
});

async function onChannelCreate(channel) {
  const guild = channel.guild;
  if (!guild || !isOn(guild.id, 'antichannelcreate')) return;
  const entry = await executorOf(guild, AuditLogEvent.ChannelCreate, channel.id);
  if (!entry || isTrusted(guild, entry.executorId)) return;
  await channel.delete('Antiraid : création de salon non autorisée').catch(() => {});
  await punish(guild, entry.executorId, `Création du salon **${channel.name}**`);
}

async function onChannelDelete(channel) {
  const guild = channel.guild;
  if (!guild) return;
  const entry = await executorOf(guild, AuditLogEvent.ChannelDelete, channel.id);
  if (entry && isTrusted(guild, entry.executorId)) await watchAdmin(guild, entry.executorId, 'suppressions de salons').catch(() => {});
  if (!isOn(guild.id, 'antichanneldelete')) return;
  if (!entry || isTrusted(guild, entry.executorId)) return;
  try {
    const props = channelProps(channel);
    await guild.channels.create({ ...props, reason: 'Antiraid : restauration du salon supprimé' });
  } catch (e) { console.error('[antiraid] restauration salon', e.message); }
  await punish(guild, entry.executorId, `Suppression du salon **${channel.name}**`);
}

async function onChannelUpdate(oldChannel, newChannel) {
  const guild = newChannel.guild;
  if (!guild || !isOn(guild.id, 'antichannelupdate')) return;
  const changed = oldChannel.name !== newChannel.name || oldChannel.topic !== newChannel.topic
    || oldChannel.nsfw !== newChannel.nsfw || oldChannel.rateLimitPerUser !== newChannel.rateLimitPerUser
    || oldChannel.parentId !== newChannel.parentId
    || oldChannel.permissionOverwrites?.cache.size !== newChannel.permissionOverwrites?.cache.size;
  const permChanged = !changed && oldChannel.permissionOverwrites && [...oldChannel.permissionOverwrites.cache.values()].some((o) => {
    const n = newChannel.permissionOverwrites.cache.get(o.id);
    return !n || n.allow.bitfield !== o.allow.bitfield || n.deny.bitfield !== o.deny.bitfield;
  });
  if (!changed && !permChanged) return;
  const entry = (await executorOf(guild, AuditLogEvent.ChannelUpdate, newChannel.id))
    || (await executorOf(guild, AuditLogEvent.ChannelOverwriteUpdate, newChannel.id))
    || (await executorOf(guild, AuditLogEvent.ChannelOverwriteCreate, newChannel.id))
    || (await executorOf(guild, AuditLogEvent.ChannelOverwriteDelete, newChannel.id));
  if (!entry || isTrusted(guild, entry.executorId)) return;
  try {
    const p = channelProps(oldChannel);
    const edit = { name: p.name, parent: p.parent, permissionOverwrites: p.permissionOverwrites };
    if (newChannel.type === ChannelType.GuildText || newChannel.type === ChannelType.GuildAnnouncement) {
      edit.topic = p.topic ?? null; edit.nsfw = !!p.nsfw; edit.rateLimitPerUser = p.rateLimitPerUser || 0;
    }
    await newChannel.edit({ ...edit, reason: 'Antiraid : restauration du salon modifié' });
  } catch (e) { console.error('[antiraid] restauration modif salon', e.message); }
  await punish(guild, entry.executorId, `Modification du salon **${oldChannel.name}**`);
}

// ---------- Rôles ----------
async function onRoleCreate(role) {
  const guild = role.guild;
  if (!isOn(guild.id, 'antirolecreate')) return;
  const entry = await executorOf(guild, AuditLogEvent.RoleCreate, role.id);
  if (!entry || isTrusted(guild, entry.executorId)) return;
  await role.delete('Antiraid : création de rôle non autorisée').catch(() => {});
  await punish(guild, entry.executorId, `Création du rôle **${role.name}**`);
}

async function onRoleDelete(role) {
  const guild = role.guild;
  const entry = await executorOf(guild, AuditLogEvent.RoleDelete, role.id);
  if (entry && isTrusted(guild, entry.executorId)) await watchAdmin(guild, entry.executorId, 'suppressions de rôles').catch(() => {});
  if (!isOn(guild.id, 'antiroledelete')) return;
  if (!entry || isTrusted(guild, entry.executorId)) return;
  await guild.roles.create({
    name: role.name, color: role.color, hoist: role.hoist, permissions: role.permissions,
    mentionable: role.mentionable, reason: 'Antiraid : restauration du rôle supprimé',
  }).catch((e) => console.error('[antiraid] restauration rôle', e.message));
  await punish(guild, entry.executorId, `Suppression du rôle **${role.name}**`);
}

async function onRoleUpdate(oldRole, newRole) {
  const guild = newRole.guild;
  const becameAdmin = !oldRole.permissions.has(P.Administrator) && newRole.permissions.has(P.Administrator);
  const watchUpdate = isOn(guild.id, 'antiroleupdate');
  const watchAdmin = isOn(guild.id, 'antiadmin') && becameAdmin;
  if (!watchUpdate && !watchAdmin) return;
  const changed = oldRole.name !== newRole.name || oldRole.color !== newRole.color || oldRole.hoist !== newRole.hoist
    || oldRole.mentionable !== newRole.mentionable || oldRole.permissions.bitfield !== newRole.permissions.bitfield;
  if (!changed) return;
  const entry = await executorOf(guild, AuditLogEvent.RoleUpdate, newRole.id);
  if (!entry || isTrusted(guild, entry.executorId)) return;
  await newRole.edit({
    name: oldRole.name, color: oldRole.color, hoist: oldRole.hoist, mentionable: oldRole.mentionable,
    permissions: oldRole.permissions, reason: 'Antiraid : restauration du rôle modifié',
  }).catch((e) => console.error('[antiraid] restauration modif rôle', e.message));
  await punish(guild, entry.executorId, `Modification du rôle **${oldRole.name}**`);
}

// ---------- Serveur, bans, webhooks, bots ----------
async function onGuildUpdate(oldGuild, newGuild) {
  if (!isOn(newGuild.id, 'antiupdate')) return;
  if (oldGuild.name === newGuild.name && oldGuild.icon === newGuild.icon && oldGuild.vanityURLCode === newGuild.vanityURLCode
    && oldGuild.verificationLevel === newGuild.verificationLevel) return;
  const entry = await executorOf(newGuild, AuditLogEvent.GuildUpdate);
  if (!entry || isTrusted(newGuild, entry.executorId)) return;
  await newGuild.edit({
    name: oldGuild.name, icon: oldGuild.iconURL({ extension: 'png', size: 1024 }),
    verificationLevel: oldGuild.verificationLevel, reason: 'Antiraid : restauration des paramètres du serveur',
  }).catch((e) => console.error('[antiraid] restauration serveur', e.message));
  await punish(newGuild, entry.executorId, 'Modification des paramètres du serveur');
}

// Un admin de confiance qui bannit beaucoup d'un coup : on ne le punit pas, on prévient dans les logs.
const burst = new Map();
async function watchAdmin(guild, userId, what) {
  const k = `${guild.id}:${userId}`, now = Date.now();
  const list = (burst.get(k) || []).filter(t => now - t < 2 * 60 * 1000);
  list.push(now);
  burst.set(k, list);
  if (list.length === 5) {
    const text = `⚠️ <@${userId}> a fait **5 ${what} en moins de 2 minutes**. Vérifie que tout est normal.`;
    await raidLog(guild, text);
    // Le propriétaire est prévenu en MP aussi, sauf si c'est lui.
    if (userId !== guild.ownerId) guild.client.users.send(guild.ownerId, `${text}\n-# Serveur : **${guild.name}**`).catch(() => {});
  }
}

async function onBanAdd(ban) {
  const guild = ban.guild;
  const entry = await executorOf(guild, AuditLogEvent.MemberBanAdd, ban.user.id);
  if (entry && isTrusted(guild, entry.executorId)) await watchAdmin(guild, entry.executorId, 'bannissements').catch(() => {});
  if (!isOn(guild.id, 'antiban')) return;
  if (!entry || isTrusted(guild, entry.executorId)) return;
  await guild.members.unban(ban.user.id, 'Antiraid : bannissement non autorisé').catch(() => {});
  await punish(guild, entry.executorId, `Bannissement de **${ban.user.tag}**`);
}

async function onWebhooksUpdate(channel) {
  const guild = channel.guild;
  if (!guild || !isOn(guild.id, 'antiwebhook')) return;
  const entry = await executorOf(guild, AuditLogEvent.WebhookCreate);
  if (!entry || isTrusted(guild, entry.executorId)) return;
  const hooks = await channel.fetchWebhooks().catch(() => null);
  const hook = hooks?.get(entry.targetId);
  if (hook) await hook.delete('Antiraid : webhook non autorisé').catch(() => {});
  await punish(guild, entry.executorId, 'Création d\'un webhook');
}

// ---------- Membres ----------
async function onJoin(member) {
  const guild = member.guild;
  const s = store.peek(guild.id, KEY);
  if (!s) return false;
  if (s.minAge && !member.user.bot && !isTrusted(guild, member.id) && Date.now() - member.user.createdTimestamp < s.minAge * 86400_000) {
    const days = Math.floor((Date.now() - member.user.createdTimestamp) / 86400_000);
    await member.send(`Ton compte Discord est trop récent pour rejoindre **${guild.name}** (il faut ${s.minAge} jours, le tien en a ${days}). Reviens plus tard !`).catch(() => {});
    await member.kick(`Compte trop récent (${days} j)`).catch(() => {});
    await raidLog(guild, `**Compte trop récent :** ${member.user.tag} (\`${member.id}\`, ${days} j) a été expulsé à son arrivée.`);
    return true;
  }
  if (s.locked && !isTrusted(guild, member.id)) {
    await member.kick('Antiraid : serveur verrouillé').catch(() => {});
    await raidLog(guild, `**Serveur verrouillé :** ${member.user.tag} (\`${member.id}\`) a été expulsé à son arrivée.`);
    return true;
  }
  if (member.user.bot && s.flags?.antibot) {
    const entry = await executorOf(guild, AuditLogEvent.BotAdd, member.id);
    if (entry && !isTrusted(guild, entry.executorId)) {
      await member.kick('Antiraid : ajout de bot non autorisé').catch(() => {});
      await punish(guild, entry.executorId, `Ajout du bot **${member.user.tag}**`);
      return true;
    }
  }
  return false;
}

async function onMemberUpdate(oldMember, newMember) {
  const guild = newMember.guild;
  const s = store.peek(guild.id, KEY);
  if (!s?.flags) return;
  const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id));
  const removed = oldMember.roles.cache.filter((r) => !newMember.roles.cache.has(r.id));

  if (s.flags.antiadmin && added.size) {
    const adminRoles = added.filter((r) => r.permissions.has(P.Administrator));
    if (adminRoles.size) {
      const entry = await executorOf(guild, AuditLogEvent.MemberRoleUpdate, newMember.id);
      if (entry && !isTrusted(guild, entry.executorId) && !isTrusted(guild, newMember.id)) {
        await newMember.roles.remove(adminRoles.map((r) => r.id), 'Antiraid : rôle administrateur non autorisé').catch(() => {});
        await punish(guild, entry.executorId, `Ajout d'un rôle administrateur à <@${newMember.id}>`);
        return;
      }
    }
  }

  // Anti down : un membre de confiance ne peut pas être dérank par quelqu'un d'autre
  if (s.flags.antidown && removed.size && isTrusted(guild, newMember.id)) {
    const entry = await executorOf(guild, AuditLogEvent.MemberRoleUpdate, newMember.id);
    if (entry && !isTrusted(guild, entry.executorId) && entry.executorId !== newMember.id) {
      await newMember.roles.add(removed.filter((r) => r.editable).map((r) => r.id), 'Antiraid : restauration des rôles').catch(() => {});
      await punish(guild, entry.executorId, `Retrait de rôles à <@${newMember.id}>`);
    }
  }
}

async function onMessage(message) {
  if (!message.guild || !message.author || message.author.bot) return false;
  if (!isOn(message.guild.id, 'antieveryone')) return false;
  if (!message.mentions.everyone) return false;
  if (isTrusted(message.guild, message.author.id)) return false;
  await message.delete().catch(() => {});
  await punish(message.guild, message.author.id, `Mention @everyone / @here dans <#${message.channelId}>`);
  return true;
}

// ---------- Panneaux ----------
const plainPanel = (children, rows = []) => {
  const c = new ContainerBuilder();
  for (const x of children) c.addTextDisplayComponents(td(x));
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
};

function renderSecur(guild, userId, prefix = '+') {
  const mark = (v) => (v ? '✅' : '❌');
  const lines = FLAGS.map(([key, label]) => `${label} : ${mark(isOn(guild.id, key))}`);
  const link = antilinkMode(guild.id);
  lines.push(`Antilink : ${mark(link !== 'off')}${link === 'invite' ? ' (invitations)' : link === 'all' ? ' (tous les liens)' : ''}`);
  lines.push('-# L\'antilink ignore la whitelist');
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ar_secon:${userId}`).setLabel('Activé').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ar_secoff:${userId}`).setLabel('Désactivé').setStyle(ButtonStyle.Secondary),
  );
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## ⛔ Panel des sécurités'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(lines.join('\n')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`-# Faites la commande ${prefix}bypass pour gérer la whitelist`))
    .addActionRowComponents(row);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

function setAll(guildId, value) {
  setFlags(guildId, FLAGS.map(([k]) => k), value);
  setAntilink(guildId, value ? 'all' : 'off');
}

function renderPunition(guild, userId) {
  const s = settings(guild.id);
  const btn = (key, label) => new ButtonBuilder().setCustomId(`ar_pun${key}:${userId}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(s.punition === key);
  return plainPanel(
    ['## ⛔ Punition raid', `Punition actuelle : \`${s.punition}\``],
    [new ActionRowBuilder().addComponents(btn('derank', 'Derank'), btn('kick', 'Kick'), btn('ban', 'Ban'))],
  );
}

async function onInteraction(interaction) {
  const [head, ownerId] = interaction.customId.split(':');
  if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  const guild = interaction.guild;
  const action = head.slice(3);
  if (action === 'secon' || action === 'secoff') {
    setAll(guild.id, action === 'secon');
    return interaction.update(renderSecur(guild, ownerId, require('./owner').guildPrefix(guild.id)));
  }
  if (action.startsWith('pun')) {
    const value = action.slice(3);
    if (!['derank', 'kick', 'ban'].includes(value)) return;
    const s = settings(guild.id);
    s.punition = value;
    store.save();
    return interaction.update(renderPunition(guild, ownerId));
  }
}

module.exports = {
  KEY, FLAGS, settings, isOn, setFlag, setFlags, setAll, antilinkMode, setAntilink, isTrusted,
  renderSecur, renderPunition, onInteraction, onMessage, onJoin, onMemberUpdate,
  onChannelCreate, onChannelDelete, onChannelUpdate, onRoleCreate, onRoleDelete, onRoleUpdate,
  onGuildUpdate, onBanAdd, onWebhooksUpdate,
};
