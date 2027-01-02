// Protections du serveur : réglages, personnes de confiance, sanction et surveillance des actions (journal d’audit).
const { AuditLogEvent, ChannelType, PermissionFlagsBits: P } = require('discord.js');
const db = require('./db');
const history = require('./history');
const joinguard = require('./joinguard');
const { isSystem } = require('./perms');
const { sendLog } = require('./punish');
const { FLAGS, LABELS } = require('../settings/protections');

const DEFAULTS = { punition: 'derank', antilink: 'off', antiscam: true, locked: false };
// Envoi d’un message qui cite un texte écrit par quelqu’un : il part tel quel, sans icône ajoutée.
const brut = (send) => (globalThis.__glowBrut ? globalThis.__glowBrut(send) : send());

// ---------- Réglages ----------
// Première fois sur un serveur : on reprend une seule fois ce que le bot Gestion y avait réglé.
function take(guildId) {
  const g = db.guild(guildId);
  if (g.protect) return;
  const old = globalThis.__glowSecur?.gestion(guildId);
  if (!old) return;
  const { trusted, minAge, ...settings } = old;
  g.protect = settings;
  for (const id of trusted) {
    const list = (g.whitelist[id] ||= []);
    if (!list.includes('all') && !list.includes('protections')) list.push('protections');
  }
  // Un anti-raid des arrivées déjà réglé dans Shield garde ses réglages.
  if (minAge && !g.joinguard) joinguard.setAge(guildId, minAge);
  db.save();
}

function read(guildId) {
  take(guildId);
  const p = db.guild(guildId).protect;
  return { ...DEFAULTS, ...p, flags: p?.flags || {} };
}

function set(guildId, { flags, ...patch }) {
  const { flags: before } = read(guildId);
  db.guild(guildId).protect = { ...db.guild(guildId).protect, ...patch, flags: { ...before, ...flags } };
  db.save();
}
const setFlags = (guildId, keys, value) => set(guildId, { flags: Object.fromEntries(keys.map((k) => [k, Boolean(value)])) });
const setAll = (guildId, value) => set(guildId, { antilink: value ? 'all' : 'off', antiscam: Boolean(value), flags: Object.fromEntries(FLAGS.map(([k]) => [k, value])) });
const isOn = (guildId, key) => Boolean(read(guildId).flags[key]);

// ---------- Confiance ----------
function isTrusted(guild, userId) {
  if (!userId) return false;
  if (userId === guild.client.user.id || userId === guild.ownerId || globalThis.__glowSecur?.ours(userId)) return true;
  if (guild.client.botOwner?.(userId) || isSystem(userId)) return true;
  const g = db.guild(guild.id);
  return g.owners.includes(userId) || Boolean(g.whitelist[userId]?.some((x) => x === 'all' || x === 'protections'));
}

// ---------- Journal et sanction ----------
const alert = (guild, lines) => sendLog(guild, { title: 'Protections', lines });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Retrouve l'auteur d'une action récente dans le journal d'audit (la plus récente parmi ces types).
async function executorOf(guild, types, targetId) {
  if (!guild.members.me?.permissions.has(P.ViewAuditLog)) return null;
  const query = types.length === 1 ? { type: types[0], limit: 6 } : { limit: 20 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const fetched = await guild.fetchAuditLogs(query).catch(() => null);
    const entry = fetched?.entries.find((e) => types.includes(e.action) && Date.now() - e.createdTimestamp < 15000 && (!targetId || e.targetId === targetId));
    if (entry?.executorId) return entry;
    await wait(900);
  }
  return null;
}

// L'auteur à sanctionner, ou null s'il est de confiance ou introuvable.
async function intruder(guild, types, targetId) {
  const entry = await executorOf(guild, types, targetId);
  return entry && !isTrusted(guild, entry.executorId) ? entry : null;
}

async function punish(guild, userId, key, detail) {
  if (!userId || isTrusted(guild, userId)) return;
  const type = read(guild.id).punition;
  const reason = `Shield · ${LABELS[key]}`;
  const member = await guild.members.fetch(userId).catch(() => null);
  let result, entryId;
  if (!member) {
    if (type === 'ban') result = await guild.bans.create(userId, { reason }).then(() => 'Ban', (e) => `Échec (${e.message})`);
    else result = 'aucune (membre absent)';
  } else if (!member.manageable && type !== 'ban') {
    result = 'impossible (rôle trop haut)';
  } else {
    const p = type === 'derank' ? { type, keep: globalThis.__glowSecur?.noderank(guild.id) || [] } : { type };
    ({ result, id: entryId } = await history.punish(member, p, reason, { module: key, detail }));
  }
  if (entryId) return sendLog(guild, { message: require('../commands/historique').log(history.find(guild.id, entryId)) });
  return alert(guild, [`**Auteur :** <@${userId}> (\`${userId}\`)`, `**Raison :** ${detail}`, `**Sanction :** ${result}`]);
}

// Une personne de confiance qui supprime ou bannit beaucoup d’un coup : on ne la punit pas, on prévient.
const burst = new Map();
async function watchTrusted(guild, userId, what) {
  if (globalThis.__glowSecur?.ours(userId) || userId === guild.client.user.id) return;
  if (!Object.values(read(guild.id).flags).some(Boolean)) return;
  const k = `${guild.id}:${userId}`, now = Date.now();
  const list = (burst.get(k) || []).filter((t) => now - t < 2 * 60000);
  list.push(now);
  burst.set(k, list);
  if (list.length !== 5) return;
  const text = `<@${userId}> a fait **5 ${what} en moins de 2 minutes**. Vérifie que tout est normal.`;
  await alert(guild, [text]);
  // Le propriétaire est prévenu en MP aussi, sauf si c'est lui.
  if (userId !== guild.ownerId) await guild.client.users.send(guild.ownerId, require('./kit').note(text, `Serveur : **${guild.name}**`)).catch(() => {});
}

// ---------- Salons ----------
const channelProps = (c) => ({
  name: c.name, type: c.type, parent: c.parentId, position: c.rawPosition,
  topic: c.topic ?? undefined, nsfw: c.nsfw ?? undefined, rateLimitPerUser: c.rateLimitPerUser ?? undefined,
  bitrate: c.bitrate ?? undefined, userLimit: c.userLimit ?? undefined,
  permissionOverwrites: c.permissionOverwrites?.cache.map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })),
});
const failed = (what) => (e) => console.error(`[protections] ${what}`, e.message);

async function onChannelCreate(channel) {
  const guild = channel.guild;
  if (!guild || !isOn(guild.id, 'antichannelcreate')) return;
  const entry = await intruder(guild, [AuditLogEvent.ChannelCreate], channel.id);
  if (!entry) return;
  await channel.delete('Shield · création de salon non autorisée').catch(failed('suppression salon'));
  await punish(guild, entry.executorId, 'antichannelcreate', `Création du salon **${channel.name}**`);
}

async function onChannelDelete(channel) {
  const guild = channel.guild;
  if (!guild) return;
  const entry = await executorOf(guild, [AuditLogEvent.ChannelDelete], channel.id);
  if (!entry) return;
  if (isTrusted(guild, entry.executorId)) return watchTrusted(guild, entry.executorId, 'suppressions de salons');
  if (!isOn(guild.id, 'antichanneldelete')) return;
  await guild.channels.create({ ...channelProps(channel), reason: 'Shield · restauration du salon supprimé' }).catch(failed('restauration salon'));
  await punish(guild, entry.executorId, 'antichanneldelete', `Suppression du salon **${channel.name}**`);
}

function channelChanged(before, after) {
  if (['name', 'topic', 'nsfw', 'rateLimitPerUser', 'parentId'].some((k) => before[k] !== after[k])) return true;
  const a = before.permissionOverwrites?.cache, b = after.permissionOverwrites?.cache;
  if (!a) return false;
  return a.size !== b.size || [...a.values()].some((o) => {
    const n = b.get(o.id);
    return !n || n.allow.bitfield !== o.allow.bitfield || n.deny.bitfield !== o.deny.bitfield;
  });
}

async function onChannelUpdate(oldChannel, newChannel) {
  const guild = newChannel.guild;
  if (!guild || !isOn(guild.id, 'antichannelupdate') || !channelChanged(oldChannel, newChannel)) return;
  const A = AuditLogEvent;
  const entry = await intruder(guild, [A.ChannelUpdate, A.ChannelOverwriteCreate, A.ChannelOverwriteUpdate, A.ChannelOverwriteDelete], newChannel.id);
  if (!entry) return;
  const p = channelProps(oldChannel);
  const edit = { name: p.name, parent: p.parent, permissionOverwrites: p.permissionOverwrites };
  if (newChannel.type === ChannelType.GuildText || newChannel.type === ChannelType.GuildAnnouncement) {
    edit.topic = p.topic ?? null; edit.nsfw = Boolean(p.nsfw); edit.rateLimitPerUser = p.rateLimitPerUser || 0;
  }
  await newChannel.edit({ ...edit, reason: 'Shield · restauration du salon modifié' }).catch(failed('restauration modif salon'));
  await punish(guild, entry.executorId, 'antichannelupdate', `Modification du salon **${oldChannel.name}**`);
}

// ---------- Rôles ----------
async function onRoleCreate(role) {
  const guild = role.guild;
  if (!isOn(guild.id, 'antirolecreate')) return;
  const entry = await intruder(guild, [AuditLogEvent.RoleCreate], role.id);
  if (!entry) return;
  await role.delete('Shield · création de rôle non autorisée').catch(failed('suppression rôle'));
  await punish(guild, entry.executorId, 'antirolecreate', `Création du rôle **${role.name}**`);
}

async function onRoleDelete(role) {
  const guild = role.guild;
  const entry = await executorOf(guild, [AuditLogEvent.RoleDelete], role.id);
  if (!entry) return;
  if (isTrusted(guild, entry.executorId)) return watchTrusted(guild, entry.executorId, 'suppressions de rôles');
  if (!isOn(guild.id, 'antiroledelete')) return;
  await guild.roles.create({
    name: role.name, color: role.color, hoist: role.hoist, permissions: role.permissions,
    mentionable: role.mentionable, reason: 'Shield · restauration du rôle supprimé',
  }).catch(failed('restauration rôle'));
  await punish(guild, entry.executorId, 'antiroledelete', `Suppression du rôle **${role.name}**`);
}

async function onRoleUpdate(oldRole, newRole) {
  const guild = newRole.guild;
  const { flags } = read(guild.id);
  const becameAdmin = !oldRole.permissions.has(P.Administrator) && newRole.permissions.has(P.Administrator);
  const key = flags.antiroleupdate ? 'antiroleupdate' : flags.antiadmin && becameAdmin ? 'antiadmin' : null;
  if (!key) return;
  if (['name', 'color', 'hoist', 'mentionable'].every((k) => oldRole[k] === newRole[k]) && oldRole.permissions.bitfield === newRole.permissions.bitfield) return;
  const entry = await intruder(guild, [AuditLogEvent.RoleUpdate], newRole.id);
  if (!entry) return;
  await newRole.edit({
    name: oldRole.name, color: oldRole.color, hoist: oldRole.hoist, mentionable: oldRole.mentionable,
    permissions: oldRole.permissions, reason: 'Shield · restauration du rôle modifié',
  }).catch(failed('restauration modif rôle'));
  await punish(guild, entry.executorId, key, `Modification du rôle **${oldRole.name}**`);
}

// ---------- Serveur, bans, webhooks ----------
async function onGuildUpdate(oldGuild, newGuild) {
  if (!isOn(newGuild.id, 'antiupdate')) return;
  if (['name', 'icon', 'vanityURLCode', 'verificationLevel'].every((k) => oldGuild[k] === newGuild[k])) return;
  const entry = await intruder(newGuild, [AuditLogEvent.GuildUpdate]);
  if (!entry) return;
  await newGuild.edit({
    name: oldGuild.name, icon: oldGuild.iconURL({ extension: 'png', size: 1024 }),
    verificationLevel: oldGuild.verificationLevel, reason: 'Shield · restauration des paramètres du serveur',
  }).catch(failed('restauration serveur'));
  await punish(newGuild, entry.executorId, 'antiupdate', 'Modification des paramètres du serveur');
}

async function onBanAdd(ban) {
  const guild = ban.guild;
  const entry = await executorOf(guild, [AuditLogEvent.MemberBanAdd], ban.user.id);
  if (!entry) return;
  if (isTrusted(guild, entry.executorId)) return watchTrusted(guild, entry.executorId, 'bannissements');
  if (!isOn(guild.id, 'antiban')) return;
  await guild.members.unban(ban.user.id, 'Shield · bannissement non autorisé').catch(failed('débannissement'));
  await punish(guild, entry.executorId, 'antiban', `Bannissement de **${ban.user.tag}**`);
}

async function onWebhooksUpdate(channel) {
  const guild = channel.guild;
  if (!guild || !isOn(guild.id, 'antiwebhook')) return;
  const entry = await intruder(guild, [AuditLogEvent.WebhookCreate]);
  if (!entry) return;
  const hooks = await channel.fetchWebhooks().catch(() => null);
  await hooks?.get(entry.targetId)?.delete('Shield · webhook non autorisé').catch(failed('suppression webhook'));
  await punish(guild, entry.executorId, 'antiwebhook', 'Création d’un webhook');
}

// ---------- Membres ----------
// Verrouillage du serveur et antibot. Renvoie true si le nouvel arrivant a été expulsé.
async function onJoin(member) {
  const guild = member.guild;
  const s = read(guild.id);
  if (s.locked && !isTrusted(guild, member.id)) {
    await member.kick('Shield · serveur verrouillé').catch(failed('expulsion'));
    await alert(guild, [`**Serveur verrouillé :** ${member.user.tag} (\`${member.id}\`) a été expulsé à son arrivée.`]);
    return true;
  }
  if (!member.user.bot || !s.flags.antibot || isTrusted(guild, member.id)) return false;
  const entry = await intruder(guild, [AuditLogEvent.BotAdd], member.id);
  if (!entry) return false;
  await member.kick('Shield · ajout de bot non autorisé').catch(failed('expulsion'));
  await punish(guild, entry.executorId, 'antibot', `Ajout du bot **${member.user.tag}**`);
  return true;
}

async function onMemberUpdate(oldMember, newMember) {
  const guild = newMember.guild;
  const { flags } = read(guild.id);
  const added = newMember.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id));
  const removed = oldMember.roles.cache.filter((r) => !newMember.roles.cache.has(r.id));

  const admin = flags.antiadmin ? added.filter((r) => r.permissions.has(P.Administrator)) : null;
  if (admin?.size && !isTrusted(guild, newMember.id)) {
    const entry = await intruder(guild, [AuditLogEvent.MemberRoleUpdate], newMember.id);
    if (entry) {
      await newMember.roles.remove(admin.map((r) => r.id), 'Shield · rôle administrateur non autorisé').catch(failed('retrait rôle'));
      return punish(guild, entry.executorId, 'antiadmin', `Ajout d’un rôle administrateur à <@${newMember.id}>`);
    }
  }

  // Anti down : les rôles d’un membre de confiance ne peuvent pas être retirés par quelqu’un d’autre.
  if (!flags.antidown || !removed.size || !isTrusted(guild, newMember.id)) return;
  const entry = await intruder(guild, [AuditLogEvent.MemberRoleUpdate], newMember.id);
  if (!entry || entry.executorId === newMember.id) return;
  await newMember.roles.add(removed.filter((r) => r.editable).map((r) => r.id), 'Shield · restauration des rôles').catch(failed('rôles rendus'));
  await punish(guild, entry.executorId, 'antidown', `Retrait de rôles à <@${newMember.id}>`);
}

// Sans le membre en mémoire, Discord.js ne signale pas ses changements de rôles.
async function warm(guild) {
  const { flags } = read(guild.id);
  if (flags.antiadmin || flags.antidown) await guild.members.fetch().catch(failed('liste des membres'));
}

// ---------- Messages ----------
const LINKS = /(https?:\/\/|www\.)\S+/i;
const INVITES = /(discord\.(gg|com\/invite|me)\/|discordapp\.com\/invite\/)\S+/i;
// Liens d'arnaque connus : faux Nitro, faux Steam, faux Discord.
const SCAM = [
  /(?:free|gratuit)\S*\s*(?:discord\s*)?nitro/i,
  /https?:\/\/(?!(?:www\.)?(?:discord\.com|discord\.gg|discordapp\.com|discord\.gift)\b)[^\s\/]*d[il1]s?c[o0]r?d[^\s\/]*\.(?!com\b|gg\b)[a-z]{2,}/i,
  /https?:\/\/(?!(?:www\.|store\.|help\.)?(?:steamcommunity\.com|steampowered\.com)\b)[^\s\/]*st[e3]a?m[^\s\/]*\.[a-z]{2,}/i,
  /(?:nitro|airdrop|giveaway).{0,40}https?:\/\/\S+\.(?:ru|xyz|click|top|gift|shop)\b/i,
];
const isScam = (t) => SCAM.some((r) => r.test(t));

// Le staff et les salons ou rôles laissés tranquilles (site) : ni liens, ni mots interdits surveillés.
function linkExempt(message) {
  const { member, guild } = message;
  if (isTrusted(guild, message.author.id)) return true;
  const calm = message.client.panelConf?.(guild.id)?.sh;
  if (calm?.channels?.some((id) => id === message.channelId || id === message.channel?.parentId)) return true;
  if (!member) return false;
  return member.permissions.has(P.Administrator) || member.permissions.has(P.ManageMessages) || Boolean(calm?.roles?.some((id) => member.roles.cache.has(id)));
}

function linkHit(s, content) {
  if (s.antiscam && isScam(content)) return ['antiscam', 'Lien d’arnaque (faux Nitro, faux Steam…)'];
  if (s.antilink !== 'off' && INVITES.test(content)) return ['antilink', 'Invitation Discord interdite'];
  if (s.antilink === 'all' && LINKS.test(content)) return ['antilink', 'Lien interdit'];
  return null;
}

// Renvoie true si le message a été effacé.
async function onMessage(message) {
  if (!message.guild || !message.author || message.author.bot) return false;
  const s = read(message.guild.id);
  if (s.flags.antieveryone && message.mentions.everyone && !isTrusted(message.guild, message.author.id)) {
    await message.delete().catch(() => {});
    await punish(message.guild, message.author.id, 'antieveryone', `Mention @everyone / @here dans <#${message.channelId}>`);
    return true;
  }
  if (!message.content) return false;
  const hit = linkHit(s, message.content);
  if ((!hit && !db.guild(message.guild.id).words?.length) || linkExempt(message)) return false;
  if (!hit) return require('./mots').onMessage(message);
  await message.delete().catch(() => {});
  const snippet = message.content.replace(/\s+/g, ' ').trim().slice(0, 400);
  await brut(() => sendLog(message.guild, { title: LABELS[hit[0]], lines: [`**Membre :** <@${message.author.id}> (\`${message.author.id}\`)`, `**Salon :** <#${message.channelId}>`, `**Raison :** ${hit[1]}`, `**Message :** ${snippet}`] }));
  return true;
}

// Message modifié : même contrôle, sinon il suffisait d'écrire un mot puis d'y ajouter un lien.
async function onEdit(before, message) {
  // Sans date de modification, Discord vient seulement d'ajouter l'aperçu d'un lien.
  if (!message?.guild || !message.editedTimestamp || before?.content === message.content) return false;
  if (message.partial) await message.fetch().catch(() => null);
  if (!message.author || message.author.bot) return false;
  // Sans le membre, on ne sait pas s'il fait partie du staff : on ne touche à rien.
  const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
  return member ? onMessage(message) : false;
}

module.exports = {
  read, set, setFlags, setAll, isOn, isTrusted, isScam, punish, warm,
  onChannelCreate, onChannelDelete, onChannelUpdate, onRoleCreate, onRoleDelete, onRoleUpdate,
  onGuildUpdate, onBanAdd, onWebhooksUpdate, onJoin, onMemberUpdate, onMessage, onEdit,
};
