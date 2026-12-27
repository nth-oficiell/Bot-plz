// +diagnostic : ce qui empêche le bot de travailler sur ce serveur (permissions, rôle trop bas, salons et rôles supprimés),
// module par module, avec la commande qui répare.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const store = require('./store');
const { card, V2 } = require('./ui');

const EVERYONE = 'everyone';
const LABELS = {
  ManageRoles: ['Gérer les rôles', 'donner ou retirer un rôle'],
  ManageChannels: ['Gérer les salons', 'tickets, vocaux temporaires, compteurs, verrouillage'],
  ManageMessages: ['Gérer les messages', 'clear, automod, filtre de mots'],
  BanMembers: ['Bannir des membres', 'bans, blacklist, antiraid'],
  KickMembers: ['Expulser des membres', 'expulsions, antiraid'],
  ModerateMembers: ['Exclure temporairement des membres', 'mute, automod'],
  ManageGuild: ['Gérer le serveur', 'suivi des invitations'],
  ManageWebhooks: ['Gérer les webhooks', 'antiwebhook'],
  ViewAuditLog: ['Voir les logs du serveur', 'antiraid et logs : savoir qui a fait quoi'],
  MoveMembers: ['Déplacer des membres', 'vocaux temporaires, move'],
  MuteMembers: ['Rendre les membres muets', 'mute vocal'],
  DeafenMembers: ['Mettre en sourdine des membres', 'sourdine vocale'],
  ManageNicknames: ['Gérer les pseudos', 'nick, antidown'],
  AttachFiles: ['Joindre des fichiers', 'images, transcripts de tickets'],
  AddReactions: ['Ajouter des réactions', 'réactions automatiques'],
};
const permName = p => LABELS[new PermissionsBitField(p).toArray()[0]]?.[0] || 'une permission';

const arr = v => (Array.isArray(v) ? v : []);
const menus = d => Object.values(d.menus || {});
// Pour chaque module réglé : `send` salons où il écrit, `rooms` salons à garder, `give` rôles qu'il donne ou retire,
// `roles` rôles cités, `perms` permissions utiles. `on` : le module est réglé et actif.
const MODULES = [
  { key: 'raid', name: 'Antiraid', cmd: 'secur', on: d => Object.values(d.flags || {}).some(Boolean), perms: d => [P.ViewAuditLog, P.BanMembers, P.ManageRoles, d.flags.antiwebhook && P.ManageWebhooks, (d.flags.antichanneldelete || d.flags.antichannelcreate || d.flags.antichannelupdate) && P.ManageChannels] },
  { key: 'automod', name: 'Automod', cmd: 'antilink', on: d => Object.values(d).some(v => v === true), perms: () => [P.ManageMessages, P.ModerateMembers] },
  { key: 'honeypot', name: 'Salon piège', cmd: 'honeypot', on: d => d.enabled, send: d => [d.logChannelId], rooms: d => [d.trapChannelId], perms: () => [P.BanMembers, P.ManageMessages] },
  { key: 'captcha', name: 'Captcha', cmd: 'captcha', on: d => d.role, send: d => [d.channel], give: d => [d.role] },
  { key: 'logchannels', name: 'Logs', cmd: (d, g) => Object.keys(d).find(t => d[t] && !g.channels.cache.has(d[t])) || 'presetlogs', on: d => Object.values(d).some(Boolean), send: d => Object.values(d), perms: () => [P.ViewAuditLog] },
  { key: 'cmdlog', name: 'Logs des commandes', cmd: 'cmd log', on: d => d.enabled, send: d => [d.channelId] },
  { key: 'join', name: 'Message de bienvenue', cmd: 'joinsettings', on: d => d.enabled, send: d => [d.channelId], needs: d => !d.channelId && 'aucun salon choisi' },
  { key: 'leave', name: 'Message de départ', cmd: null, on: d => d.enabled, send: d => [d.channelId], needs: d => !d.channelId && 'aucun salon choisi' },
  { key: 'autorole', name: 'Rôles à l’arrivée', cmd: 'autoroles', on: d => arr(d.roles).length, give: d => d.roles },
  { key: 'levels', name: 'Niveaux', cmd: 'levels', on: d => d.enabled, send: d => [d.channelId === 'off' ? null : d.channelId], rooms: d => arr(d.noXpChannels), give: d => arr(d.rewards).map(r => r.roleId), roles: d => arr(d.noXpRoles) },
  { key: 'invites', name: 'Récompenses d’invitations', cmd: 'recompenses', on: d => arr(d.rewards).length, give: d => d.rewards.map(r => r.role), perms: () => [P.ManageGuild] },
  { key: 'tickets', name: 'Tickets', cmd: 'ticket', on: d => arr(d.options).length, send: d => [d.panel?.channelId, ...d.options.map(o => o.logChannel)], rooms: d => [d.settings?.defaultCategory, ...d.options.map(o => o.category)], roles: d => d.options.flatMap(o => [...arr(o.accessRoles), ...arr(o.mentionRoles)]), perms: () => [P.ManageChannels, P.ManageRoles, P.AttachFiles] },
  { key: 'prison', name: 'Prison', cmd: 'prison', on: d => d.enabled, send: d => [d.jailChannelId, d.logChannelId], give: d => [d.roleId], perms: () => [P.ManageChannels] },
  { key: 'moderation', name: 'Rôle muet', cmd: 'muterole', on: d => d.muteRoleId, give: d => [d.muteRoleId] },
  { key: 'appeals', name: 'Appels de ban', cmd: 'appel', on: d => d.on, send: d => [d.channel], perms: () => [P.BanMembers] },
  { key: 'quota', name: 'Quota du staff', cmd: 'quota', on: d => d.on, send: d => [d.announce, d.logs, d.threads], rooms: d => arr(d.ignored), give: d => [...arr(d.grades), ...arr(d.staffRoles)], roles: d => arr(d.ping), needs: d => !arr(d.staffRoles).length && !arr(d.grades).length && 'aucun rôle staff choisi, personne n’est suivi' },
  { key: 'tempvoice', name: 'Vocaux temporaires', cmd: 'tempvoice', on: d => d.sourceId || d.categoryId, rooms: d => [d.sourceId, d.categoryId, d.backupCategoryId], roles: d => [...arr(d.required), ...arr(d.forbidden)], perms: () => [P.ManageChannels, P.MoveMembers, P.ManageRoles] },
  { key: 'voice', name: 'Rôles en vocal', cmd: 'voiceroles', on: d => arr(d.voiceroles).length, give: d => d.voiceroles },
  { key: 'live', name: 'Classements en direct', cmd: 'live', on: d => d.enabled, send: d => Object.values(d.channels || {}), rooms: d => [d.category], perms: () => [P.AttachFiles] },
  { key: 'compteurs', name: 'Compteurs', cmd: 'compteur', on: d => arr(d.list).length, rooms: d => d.list.map(c => c.channelId), perms: () => [P.ManageChannels] },
  { key: 'soutien', name: 'Rôles soutien', cmd: 'soutien', on: d => d.statusEnabled || d.tagEnabled, give: d => [d.statusEnabled && d.statusRole, d.tagEnabled && d.tagRole], needs: d => ((d.statusEnabled && !d.statusRole) || (d.tagEnabled && !d.tagRole)) && 'aucun rôle choisi' },
  { key: 'rolemenu', name: 'Menus de rôles', cmd: 'rolemenu', on: d => menus(d).length, give: d => menus(d).flatMap(m => arr(m.options).map(o => o.roleId)) },
  { key: 'msgrole', name: 'Messages à rôles', cmd: 'msgrole', on: d => menus(d).length, give: d => menus(d).flatMap(m => arr(m.options).map(o => o.roleId)) },
  { key: 'economie', name: 'Boutique de rôles', cmd: 'boutique', on: d => arr(d.shop).length, give: d => d.shop.map(x => x.role) },
  { key: 'annonces', name: 'Annonces Twitch et YouTube', cmd: 'annonces', on: d => arr(d).length, send: d => d.map(a => a.channel), roles: d => d.map(a => a.role) },
  { key: 'programmes', name: 'Messages programmés', cmd: 'programmes', on: d => arr(d).length, send: d => d.map(a => a.channel) },
  { key: 'autoreact', name: 'Réactions automatiques', cmd: 'autoreact', on: d => arr(d.list).length, rooms: d => d.list.map(x => x.channel), perms: () => [P.AddReactions] },
  { key: 'counting', name: 'Salon de comptage', cmd: 'comptage', on: d => d.channel, send: d => [d.channel] },
  { key: 'bump', name: 'Rappel de bump', cmd: 'bump', on: d => d.on, send: d => [d.channel], roles: d => [d.role] },
  { key: 'utility', name: 'Messages épinglés en bas', cmd: 'sticky', on: d => Object.keys(d.sticky || {}).length, send: d => Object.keys(d.sticky) },
  { key: 'autoclear', name: 'Salons qui se vident seuls', cmd: 'autoclear', on: d => Object.keys(d).length, rooms: d => Object.keys(d), perms: () => [P.ManageMessages] },
  { key: 'gwreport', name: 'Signalements de giveaway', cmd: 'gwsignal', on: d => d.staff, roles: d => [d.staff] },
  { key: 'salonsroles', name: 'Salons spéciaux et rôles des boosters', cmd: 'roleboosters', on: d => arr(d.piconly).length || arr(d.autoboost).length || Object.keys(d.autothread || {}).length || d.modchannel, rooms: d => [d.modchannel, ...arr(d.piconly), ...Object.keys(d.autothread || {})], give: d => arr(d.autoboost) },
];

const ID = /^\d{17,20}$/;
const ids = list => [...new Set(arr(list).filter(x => typeof x === 'string' && x !== EVERYONE && ID.test(x)))];
const few = list => (list.length > 3 ? `${list.slice(0, 3).join(', ')} et ${list.length - 3} de plus` : list.join(', '));

// Renvoie { missing, off: [{ name, cmd, problems }], ok: [noms] }.
function scan(guild) {
  const me = guild.members.me;
  const admin = me.permissions.has(P.Administrator);
  const missing = admin ? [] : Object.keys(LABELS).filter(k => !me.permissions.has(P[k]));
  const top = me.roles.highest.position;
  const off = [], ok = [];
  for (const m of MODULES) {
    const d = store.peek(guild.id, m.key);
    if (!d) continue;
    const problems = [];
    try {
      if (!m.on(d)) continue;
      const send = ids(m.send?.(d)), rooms = ids(m.rooms?.(d)), give = ids(m.give?.(d)), roles = ids(m.roles?.(d));
      const lostRooms = [...new Set([...send, ...rooms])].filter(id => !guild.channels.cache.has(id)).length;
      const lostRoles = [...new Set([...give, ...roles])].filter(id => !guild.roles.cache.has(id)).length;
      if (lostRooms) problems.push(lostRooms > 1 ? `${lostRooms} salons réglés n’existent plus` : 'un salon réglé n’existe plus');
      if (lostRoles) problems.push(lostRoles > 1 ? `${lostRoles} rôles réglés n’existent plus` : 'un rôle réglé n’existe plus');
      const mute = send.map(id => guild.channels.cache.get(id)).filter(c => c && !c.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages]));
      if (mute.length) problems.push(`je ne peux pas écrire dans ${few(mute.map(c => `<#${c.id}>`))}`);
      const high = give.map(id => guild.roles.cache.get(id)).filter(r => r && !r.managed && r.position >= top);
      if (high.length) problems.push(`${few(high.map(r => `<@&${r.id}>`))} ${high.length > 1 ? 'sont' : 'est'} au-dessus de mon rôle, je ne peux pas ${high.length > 1 ? 'les' : 'le'} donner`);
      const auto = give.map(id => guild.roles.cache.get(id)).filter(r => r?.managed);
      if (auto.length) problems.push(`${few(auto.map(r => `<@&${r.id}>`))} appartient à un bot ou aux boosts, personne ne peut le donner`);
      const need = [...arr(m.perms?.(d)), ...(give.length ? [P.ManageRoles] : [])].filter(Boolean).filter(p => !me.permissions.has(p));
      if (need.length) problems.push(`il me manque ${[...new Set(need.map(p => `« ${permName(p)} »`))].join(', ')}`);
      const extra = m.needs?.(d);
      if (extra) problems.push(extra);
    } catch (e) { console.error(`[diagnostic] ${m.key} :`, e.message); continue; }
    if (problems.length) off.push({ name: m.name, cmd: typeof m.cmd === 'function' ? m.cmd(d, guild) : m.cmd, problems }); else ok.push(m.name);
  }
  return { admin, missing, off, ok, high: top, total: guild.roles.cache.size };
}

const again = () => new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('dg_again').setLabel('Vérifier à nouveau').setStyle(ButtonStyle.Secondary));

function panel(guild) {
  const r = scan(guild);
  const prefix = require('./owner').guildPrefix(guild.id) || '+';
  const me = guild.members.me;
  const count = r.off.length + (r.missing.length ? 1 : 0);
  const parts = ['## Diagnostic du bot', count
    ? `**${count} point${count > 1 ? 's' : ''} à corriger** sur ce serveur.`
    : '**Tout est en ordre** sur ce serveur : permissions, rôles et salons.'];
  if (r.missing.length) {
    parts.push('-', '**Permissions qui me manquent**', ...r.missing.map(k => `- ${LABELS[k][0]} (${LABELS[k][1]})`),
      `-# À cocher dans Paramètres du serveur, Rôles, <@&${me.roles.botRole?.id || me.roles.highest.id}>.`);
  }
  if (r.off.length) {
    parts.push('-', '**Réglages à revoir**', ...r.off.map(o => `- **${o.name}** : ${o.problems.join(' ; ')}. ${o.cmd ? `À revoir avec \`${prefix}${o.cmd}\`` : 'À revoir sur le site'}`));
    if (r.off.some(o => o.problems.some(p => p.includes('au-dessus de mon rôle')))) parts.push('-# Pour un rôle trop haut : Paramètres du serveur, Rôles, et glisse mon rôle au-dessus.');
  }
  if (r.ok.length) parts.push('-', `**En ordre :** ${r.ok.join(', ')}`);
  return { components: [card(null, parts, ['-', again()])], flags: V2, allowedMentions: { parse: [] } };
}

const allowed = i => i.memberPermissions?.has(P.ManageGuild);
const denied = () => ({ components: [card(null, ['Il faut la permission **Gérer le serveur** pour ce bouton.'])], flags: V2 | MessageFlags.Ephemeral });

module.exports = {
  MODULES, scan, panel,
  command: i => i.reply(panel(i.guild)),
  onInteraction: i => (allowed(i) ? i.update(panel(i.guild)) : i.reply(denied())),
};
