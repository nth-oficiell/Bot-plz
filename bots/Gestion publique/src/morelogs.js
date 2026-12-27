// Salons de logs en plus : arrivées/départs, vocal, rôles, salons, membres (pseudos), invitations, serveur.
// Chaque type a son salon (+joinlog, +voicelog, …). Sans salon réglé, rien n'est envoyé.
const { AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const logs = require('./logs');

const send = (guild, type, title, lines) => {
  if (!guild || !logs.getChannelId(guild.id, type)) return;
  return logs.sendLog(guild, title, lines.filter(Boolean).join('\n'), null, type);
};
const who = u => (u ? `<@${u.id}> (\`${u.tag || u.username || u.id}\`)` : 'inconnu');
const ts = ms => `<t:${Math.floor(ms / 1000)}:R>`;

// Qui a fait l'action (journal d'audit), si le bot peut le lire.
async function by(guild, type, targetId) {
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return null;
  await new Promise(r => setTimeout(r, 800));
  const f = await guild.fetchAuditLogs({ type, limit: 5 }).catch(() => null);
  const e = f?.entries.find(x => Date.now() - x.createdTimestamp < 15000 && (!targetId || x.targetId === targetId));
  return e?.executorId ? `**Par :** <@${e.executorId}>` : null;
}

// ---------- Arrivées et départs ----------
async function join(member) {
  const age = Date.now() - member.user.createdTimestamp;
  await send(member.guild, 'joinlog', 'Membre arrivé', [
    `**Membre :** ${who(member.user)}`, `**ID :** \`${member.id}\``,
    `**Compte créé :** ${ts(member.user.createdTimestamp)}${age < 7 * 86400_000 ? ' (compte récent)' : ''}`,
    `**Membres :** ${member.guild.memberCount}`]);
}
async function leave(member) {
  const roles = member.roles?.cache?.filter(r => r.id !== member.guild.id).map(r => `<@&${r.id}>`) || [];
  await send(member.guild, 'joinlog', 'Membre parti', [
    `**Membre :** ${who(member.user)}`, `**ID :** \`${member.id}\``,
    member.joinedTimestamp ? `**Arrivé :** ${ts(member.joinedTimestamp)}` : null,
    roles.length ? `**Rôles :** ${roles.slice(0, 20).join(' ')}` : null,
    `**Membres restants :** ${member.guild.memberCount}`]);
}

// ---------- Vocal ----------
async function voice(oldS, newS) {
  const m = newS.member || oldS.member;
  if (!m || m.user.bot) return;
  const g = newS.guild;
  if (!oldS.channelId && newS.channelId) return send(g, 'voicelog', 'Arrivée en vocal', [`**Membre :** ${who(m.user)}`, `**Salon :** <#${newS.channelId}>`]);
  if (oldS.channelId && !newS.channelId) return send(g, 'voicelog', 'Départ du vocal', [`**Membre :** ${who(m.user)}`, `**Salon :** <#${oldS.channelId}>`]);
  if (oldS.channelId !== newS.channelId) return send(g, 'voicelog', 'Changement de vocal', [`**Membre :** ${who(m.user)}`, `**Avant :** <#${oldS.channelId}>`, `**Après :** <#${newS.channelId}>`]);
  const flags = [['serverMute', 'Muet par le serveur'], ['serverDeaf', 'Sourd par le serveur'], ['streaming', 'Partage d’écran'], ['selfVideo', 'Caméra']];
  for (const [k, label] of flags) if (!!oldS[k] !== !!newS[k]) return send(g, 'voicelog', `${label} : ${newS[k] ? 'activé' : 'désactivé'}`, [`**Membre :** ${who(m.user)}`, `**Salon :** <#${newS.channelId}>`]);
}

// ---------- Rôles ----------
async function memberRoles(oldM, newM) {
  if (!oldM?.roles?.cache || newM.user.bot) return;
  const added = newM.roles.cache.filter(r => !oldM.roles.cache.has(r.id));
  const removed = oldM.roles.cache.filter(r => !newM.roles.cache.has(r.id));
  if (!added.size && !removed.size) return;
  await send(newM.guild, 'rolelog', 'Rôles d’un membre modifiés', [
    `**Membre :** ${who(newM.user)}`,
    added.size ? `**Ajoutés :** ${added.map(r => `<@&${r.id}>`).join(' ')}` : null,
    removed.size ? `**Retirés :** ${removed.map(r => `<@&${r.id}>`).join(' ')}` : null,
    await by(newM.guild, AuditLogEvent.MemberRoleUpdate, newM.id)]);
}
async function roleCreate(r) { await send(r.guild, 'rolelog', 'Rôle créé', [`**Rôle :** <@&${r.id}> (\`${r.name}\`)`, await by(r.guild, AuditLogEvent.RoleCreate, r.id)]); }
async function roleDelete(r) { await send(r.guild, 'rolelog', 'Rôle supprimé', [`**Rôle :** \`${r.name}\` (\`${r.id}\`)`, await by(r.guild, AuditLogEvent.RoleDelete, r.id)]); }
async function roleUpdate(a, b) {
  const ch = [];
  if (a.name !== b.name) ch.push(`**Nom :** \`${a.name}\` → \`${b.name}\``);
  if (a.color !== b.color) ch.push(`**Couleur :** \`#${a.color.toString(16).padStart(6, '0')}\` → \`#${b.color.toString(16).padStart(6, '0')}\``);
  if (a.permissions.bitfield !== b.permissions.bitfield) {
    const plus = b.permissions.toArray().filter(p => !a.permissions.has(p)), minus = a.permissions.toArray().filter(p => !b.permissions.has(p));
    if (plus.length) ch.push(`**Permissions ajoutées :** ${plus.join(', ')}`);
    if (minus.length) ch.push(`**Permissions retirées :** ${minus.join(', ')}`);
  }
  if (a.hoist !== b.hoist) ch.push(`**Affiché à part :** ${b.hoist ? 'oui' : 'non'}`);
  if (a.mentionable !== b.mentionable) ch.push(`**Mentionnable :** ${b.mentionable ? 'oui' : 'non'}`);
  if (!ch.length) return;
  await send(b.guild, 'rolelog', 'Rôle modifié', [`**Rôle :** <@&${b.id}>`, ...ch, await by(b.guild, AuditLogEvent.RoleUpdate, b.id)]);
}

// ---------- Salons ----------
async function channelCreate(c) { if (c.guild) await send(c.guild, 'channellog', 'Salon créé', [`**Salon :** <#${c.id}> (\`${c.name}\`)`, c.parent ? `**Catégorie :** ${c.parent.name}` : null, await by(c.guild, AuditLogEvent.ChannelCreate, c.id)]); }
async function channelDelete(c) { if (c.guild) await send(c.guild, 'channellog', 'Salon supprimé', [`**Salon :** \`${c.name}\` (\`${c.id}\`)`, c.parent ? `**Catégorie :** ${c.parent.name}` : null, await by(c.guild, AuditLogEvent.ChannelDelete, c.id)]); }
async function channelUpdate(a, b) {
  if (!b.guild) return;
  const ch = [];
  if (a.name !== b.name) ch.push(`**Nom :** \`${a.name}\` → \`${b.name}\``);
  if ((a.topic || '') !== (b.topic || '')) ch.push(`**Sujet :** ${(b.topic || 'aucun').slice(0, 300)}`);
  if (a.parentId !== b.parentId) ch.push(`**Catégorie :** ${a.parent?.name || 'aucune'} → ${b.parent?.name || 'aucune'}`);
  if ((a.rateLimitPerUser || 0) !== (b.rateLimitPerUser || 0)) ch.push(`**Mode lent :** ${a.rateLimitPerUser || 0} s → ${b.rateLimitPerUser || 0} s`);
  if (!!a.nsfw !== !!b.nsfw) ch.push(`**NSFW :** ${b.nsfw ? 'oui' : 'non'}`);
  const perms = x => JSON.stringify([...(x.permissionOverwrites?.cache?.values() || [])].map(o => [o.id, String(o.allow.bitfield), String(o.deny.bitfield)]).sort());
  if (perms(a) !== perms(b)) ch.push('**Permissions du salon modifiées**');
  if (!ch.length) return;
  await send(b.guild, 'channellog', 'Salon modifié', [`**Salon :** <#${b.id}>`, ...ch, await by(b.guild, AuditLogEvent.ChannelUpdate, b.id)]);
}

// ---------- Membres (pseudos, avatar) ----------
async function nick(oldM, newM) {
  if (!oldM || oldM.nickname === newM.nickname) return;
  await send(newM.guild, 'memberlog', 'Pseudo modifié', [`**Membre :** ${who(newM.user)}`, `**Avant :** ${oldM.nickname || '*aucun*'}`, `**Après :** ${newM.nickname || '*aucun*'}`]);
}
async function userUpdate(a, b) {
  if (!a || b.bot) return;
  const ch = [];
  if (a.username !== b.username) ch.push(`**Nom d’utilisateur :** \`${a.username}\` → \`${b.username}\``);
  if ((a.globalName || '') !== (b.globalName || '')) ch.push(`**Nom affiché :** ${a.globalName || '*aucun*'} → ${b.globalName || '*aucun*'}`);
  if (a.avatar !== b.avatar) ch.push('**Photo de profil changée**');
  if (!ch.length) return;
  for (const g of b.client.guilds.cache.values()) if (g.members.cache.has(b.id)) await send(g, 'memberlog', 'Profil modifié', [`**Membre :** ${who(b)}`, ...ch]);
}

// ---------- Invitations ----------
async function inviteCreate(inv) {
  if (!inv.guild?.channels) return;
  await send(inv.guild, 'invitelog', 'Invitation créée', [`**Code :** \`${inv.code}\``, inv.inviter ? `**Par :** ${who(inv.inviter)}` : null, inv.channelId ? `**Salon :** <#${inv.channelId}>` : null,
    `**Utilisations max :** ${inv.maxUses || 'illimité'}`, `**Expire :** ${inv.maxAge ? ts(Date.now() + inv.maxAge * 1000) : 'jamais'}`]);
}
async function inviteDelete(inv) { if (inv.guild?.channels) await send(inv.guild, 'invitelog', 'Invitation supprimée', [`**Code :** \`${inv.code}\``, inv.channelId ? `**Salon :** <#${inv.channelId}>` : null]); }

// ---------- Serveur ----------
async function guildUpdate(a, b) {
  const ch = [];
  if (a.name !== b.name) ch.push(`**Nom :** \`${a.name}\` → \`${b.name}\``);
  if (a.icon !== b.icon) ch.push('**Icône changée**');
  if (a.banner !== b.banner) ch.push('**Bannière changée**');
  if (a.vanityURLCode !== b.vanityURLCode) ch.push(`**Lien perso :** ${a.vanityURLCode || 'aucun'} → ${b.vanityURLCode || 'aucun'}`);
  if (a.verificationLevel !== b.verificationLevel) ch.push(`**Niveau de vérification :** ${a.verificationLevel} → ${b.verificationLevel}`);
  if (a.ownerId !== b.ownerId) ch.push(`**Propriétaire :** <@${a.ownerId}> → <@${b.ownerId}>`);
  if (a.afkChannelId !== b.afkChannelId) ch.push(`**Salon AFK :** ${b.afkChannelId ? `<#${b.afkChannelId}>` : 'aucun'}`);
  if (!ch.length) return;
  await send(b, 'serverlog', 'Serveur modifié', [...ch, await by(b, AuditLogEvent.GuildUpdate)]);
}

const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error('[logs]', e); } };
module.exports = Object.fromEntries(Object.entries({ join, leave, voice, memberRoles, roleCreate, roleDelete, roleUpdate, channelCreate, channelDelete, channelUpdate, nick, userUpdate, inviteCreate, inviteDelete, guildUpdate }).map(([k, f]) => [k, safe(f)]));
