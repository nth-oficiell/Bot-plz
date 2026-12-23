// Salons et rôles (repris de Gestion classic, adapté à Gestion V4) :
// configuration par serveur, protections automatiques et panneau editrole.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits: P
} = require('discord.js');
const store = require('./store');
const { payload, UserError, hasPerm } = require('./core');
const { modal, short, parseColor, ephemeral } = require('./ui');

const KEY = 'salonsroles';
const NO_MENTIONS = { parse: [] };
// Permissions qu'un rôle attribué automatiquement ne doit pas avoir
const DANGEROUS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks,
  P.BanMembers, P.KickMembers, P.ModerateMembers, P.MentionEveryone, P.ManageMessages];

const defaults = () => ({
  modchannel: null, norenew: [], piconly: [], autothread: {},
  antiaddrole: [], antibanrole: [], antidelrole: [], noderank: [], autoboost: [],
  limits: {}, nick: [], rolesave: false, saved: {}, temp: [],
});

function conf(guildId) {
  const base = defaults();
  const c = store.get(guildId, KEY, base);
  for (const [k, v] of Object.entries(base)) if (c[k] === undefined || c[k] === null) c[k] = structuredClone(v);
  return c;
}
const peek = (guildId) => (store.peek(guildId, KEY) ? conf(guildId) : null);

// ---------- Contrôles utilisés par le reste du bot ----------
const hasAny = (member, ids) => ids.some((id) => member.roles?.cache?.has(id));
const banProtected = (member) => { const c = peek(member.guild.id); return !!c && hasAny(member, c.antibanrole); };
const renewProtected = (channel) => !!peek(channel.guild.id)?.norenew.includes(channel.id);
const keptOnDerank = (guildId) => peek(guildId)?.noderank || [];
const roleBlocked = (guildId, key, roleId) => !!peek(guildId)?.[key]?.includes(roleId);

// Renvoie true si la commande de modération doit être ignorée hors du salon de modération
async function wrongModChannel(message, cmd, category) {
  const id = peek(message.guild?.id)?.modchannel;
  if (!id || cmd === 'modchannel' || message.channel.id === id || !message.guild.channels?.cache?.has(id)) return false;
  const moderation = category === 'moderation' || category === 'salons' || ['jail', 'unjail'].includes(cmd);
  if (!moderation || message.author.id === message.guild.ownerId) return false;
  await message.channel.send(payload({ body: `Les commandes de modération s'utilisent dans <#${id}>.` })).catch(() => {});
  return true;
}

// ---------- Hiérarchie ----------
const elevated = (ctx) => ctx.author.id === ctx.guild.ownerId || !!ctx.member?.permissions?.has(P.Administrator);
function checkRole(ctx, role) {
  if (!role) throw new UserError('Rôle introuvable.');
  if (role.id === ctx.guild.id || role.managed) throw new UserError('Ce rôle ne peut pas être géré.');
  if (!role.editable) throw new UserError(`Mon rôle n'est pas assez haut pour gérer **${role.name}**.`);
  if (!elevated(ctx) && (ctx.member?.roles?.highest?.position ?? 0) <= role.position) {
    throw new UserError(`Ton rôle doit être supérieur à **${role.name}**.`);
  }
  return role;
}
function checkAutoRole(ctx, role) {
  checkRole(ctx, role);
  if (role.permissions.any(DANGEROUS)) throw new UserError(`**${role.name}** a des permissions sensibles : il ne peut pas être attribué automatiquement.`);
  return role;
}
function checkMember(ctx, member) {
  if (!member) throw new UserError('Membre introuvable.');
  if (!elevated(ctx) && member.id !== ctx.author.id
    && member.roles.highest.position >= ctx.member.roles.highest.position) {
    throw new UserError('Ce membre a un rôle supérieur ou égal au tien.');
  }
  return member;
}

// ---------- Panneau editrole ----------
function editPanel(role, userId) {
  const btn = (action, label) => new ButtonBuilder().setCustomId(`er_${action}:${userId}:${role.id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  return payload({
    title: 'Modifier un rôle',
    body: `Rôle : ${role}\nNom : **${role.name}**\nCouleur : \`${role.hexColor}\`\nAffiché séparément : **${role.hoist ? 'oui' : 'non'}**\nMentionnable : **${role.mentionable ? 'oui' : 'non'}**`,
    rows: [new ActionRowBuilder().addComponents(btn('name', 'Nom'), btn('color', 'Couleur'), btn('hoist', 'Séparé'), btn('mention', 'Mentionnable'))]
  });
}

async function onInteraction(i) {
  const [head, userId, roleId] = String(i.customId || '').split(':');
  if (!head?.startsWith('er_')) return false;
  const deny = (content) => i.reply({ ...ephemeral(content) });
  if (i.user.id !== userId) return deny("Ce menu ne t'appartient pas.");
  const permissions = require('./permissions');
  const verdict = permissions.check({ guild: i.guild, member: i.member, user: i.user, channel: i.channel }, 'editrole');
  if (!verdict.ok || !(verdict.bypass || i.guild?.ownerId === i.user.id || hasPerm(i.member, i.user, [P.ManageRoles]))) {
    return deny("Tu n'as pas la permission d'utiliser cette commande.");
  }
  const role = i.guild?.roles?.cache.get(roleId);
  if (!role) return deny('Rôle introuvable.');
  try {
    checkRole({ guild: i.guild, member: i.member, author: i.user }, role);
  } catch (e) {
    return deny(e.message);
  }
  const action = head.slice(3);
  const reason = `Editrole par ${i.user.tag}`;
  if (action === 'name' || action === 'color') {
    return i.showModal(modal(`er_m${action}:${userId}:${roleId}`, 'Modifier le rôle',
      [[action === 'name' ? 'Nouveau nom' : 'Couleur hexadécimale', short('value', true, { max: action === 'name' ? 100 : 7 })]]));
  }
  await i.deferUpdate();
  if (action === 'hoist') await role.setHoist(!role.hoist, reason);
  else if (action === 'mention') await role.setMentionable(!role.mentionable, reason);
  else {
    const value = String(i.fields.getTextInputValue('value') || '').trim();
    if (action === 'mname') {
      if (!value) return i.followUp(ephemeral('Le nom ne peut pas être vide.'));
      await role.setName(value.slice(0, 100), reason);
    } else {
      const color = parseColor(value);
      if (color === null) return i.followUp(ephemeral('Couleur invalide (ex : #5865F2).'));
      await role.edit({ colors: { primaryColor: color }, reason });
    }
  }
  return i.editReply(editPanel(i.guild.roles.cache.get(roleId), userId));
}

// ---------- Salons à selfie et autothread ----------
async function onMessage(message) {
  if (!message.guild || message.system || message.author?.bot) return false;
  const c = peek(message.guild.id);
  if (!c) return false;
  if (c.piconly.includes(message.channel.id)) {
    const photo = message.attachments.some((a) => a.contentType?.startsWith('image/'));
    if (!photo && !message.member?.permissions.has(P.ManageMessages)) {
      await message.delete().catch(() => {});
      return true;
    }
  }
  const thread = c.autothread[message.channel.id];
  if (thread) {
    const name = ((message.content || '').replace(/<[^>]+>/g, '').trim() || `Fil de ${message.author.username}`).slice(0, 90);
    const t = await message.startThread({ name, reason: 'Autothread' }).catch(() => null);
    if (t && thread.message) await t.send({ content: thread.message, allowedMentions: NO_MENTIONS }).catch(() => {});
  }
  return false;
}

// ---------- Rôles automatiques ----------
async function give(member, id, reason) {
  const role = member.guild.roles.cache.get(id);
  if (!role || role.managed || !role.editable || role.permissions.any(DANGEROUS) || member.roles.cache.has(id)) return;
  await member.roles.add(role, reason).catch(() => {});
}

async function syncNick(member) {
  const c = peek(member.guild?.id);
  if (!c || member.user?.bot) return;
  const names = [member.displayName, member.user.username].join('\n').toLowerCase();
  for (const n of c.nick) if (names.includes(n.text)) await give(member, n.role, 'Nickrole');
}

async function onJoin(member) {
  const c = peek(member.guild?.id);
  if (!c) return;
  if (c.rolesave) for (const id of c.saved[member.id] || []) await give(member, id, 'Rolesave');
  for (const t of c.temp) if (t.user === member.id && t.until > Date.now()) await give(member, t.role, 'Temprole');
  await syncNick(member);
}

function onLeave(member) {
  const c = peek(member.guild?.id);
  if (!c?.rolesave || member.partial || member.user?.bot) return;
  c.saved[member.id] = member.roles.cache.filter((r) => r.id !== member.guild.id && !r.managed).map((r) => r.id);
  store.save();
}

async function onUpdate(oldMember, member) {
  const c = peek(member.guild?.id);
  if (!c) return;
  if (!oldMember.partial) {
    if (!oldMember.premiumSince && member.premiumSince) for (const id of c.autoboost) await give(member, id, 'Boost du serveur');
    if (oldMember.premiumSince && !member.premiumSince) {
      for (const id of c.autoboost) if (member.roles.cache.has(id)) await member.roles.remove(id, 'Fin du boost').catch(() => {});
    }
    // Limite de membres : le rôle qui vient d'être ajouté est retiré s'il dépasse
    const added = member.roles.cache.filter((r) => !oldMember.roles.cache.has(r.id) && c.limits[r.id]);
    if (added.size) {
      if (member.guild.members.cache.size < member.guild.memberCount) await member.guild.members.fetch().catch(() => {});
      for (const role of added.values()) {
        if (role.members.size > c.limits[role.id]) await member.roles.remove(role, 'Limite du rôle atteinte').catch(() => {});
      }
    }
  }
  await syncNick(member);
}

async function sweep(client) {
  for (const guildId of store.guildsWith(KEY)) {
    const guild = client.guilds.cache.get(guildId);
    const c = conf(guildId);
    const expired = c.temp.filter((t) => t.until <= Date.now());
    if (!guild || !expired.length) continue;
    for (const t of expired) {
      const member = await guild.members.fetch(t.user).catch(() => null);
      if (member) {
        const ok = await member.roles.remove(t.role, 'Temprole expiré').then(() => true).catch((e) => e.code === 10011);
        if (!ok) continue; // nouvel essai au prochain passage
      }
      c.temp = c.temp.filter((x) => x !== t);
    }
    store.save();
  }
}

let timer = null;
function start(client) {
  if (timer) return;
  const tick = () => sweep(client).catch((e) => console.error('[temprole]', e));
  tick();
  timer = setInterval(tick, 15000);
}

module.exports = {
  KEY, DANGEROUS, conf, peek, banProtected, renewProtected, keptOnDerank, roleBlocked, wrongModChannel,
  elevated, checkRole, checkAutoRole, checkMember, editPanel, onInteraction,
  onMessage, syncNick, onJoin, onLeave, onUpdate, sweep, start,
};
