// Commandes à préfixe « Gestion des salons » et « Gestion Rôle ». Réponses en containers sans couleur.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits: P, MessageFlags,
} = require('discord.js');
const store = require('./store');
const ensemble = require('./ensemble');
const { td, V2, ContainerBuilder, modal, short, parseColor, ephemeral } = require('./ui');
const { hasPerm, parseDuration, fmtDuration, friendlyError, isBotOwner, isBotBuyer } = require('./slash-core');
const ownerMod = require('./owner');

const KEY = 'salonsroles';
const ID = /^\d{17,20}$/;
const NO_MENTIONS = { parse: [] };
// Permissions qu'un rôle attribué automatiquement ne doit pas avoir
const DANGEROUS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks,
  P.BanMembers, P.KickMembers, P.ModerateMembers, P.MentionEveryone, P.ManageMessages];

const defaults = () => ({
  modchannel: null, norenew: [], piconly: [], autothread: {},
  antiaddrole: [], antibanrole: [], antidelrole: [], noderank: [], autoboost: [],
  limits: {}, nick: [], rolesave: false, saved: {}, temp: [], protectrole: [], wl: [],
});
function conf(guildId) {
  // Toujours le même objet : il reste valable après un await (store.get en recrée un à chaque appel)
  let c = store.peek(guildId, KEY);
  if (!c) store.set(guildId, KEY, (c = {}));
  for (const [k, v] of Object.entries(defaults())) c[k] ??= v;
  return c;
}
const peek = (guildId) => (store.peek(guildId, KEY) ? conf(guildId) : null);

// ---------- Réponses ----------
function view(body, rows = []) {
  const c = new ContainerBuilder().addTextDisplayComponents(td(String(body).slice(0, 3900)));
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}
const say = (message, body, rows) => message.channel.send(view(body, rows));
class UserError extends Error {}
const stop = (text) => { throw new UserError(text); };

// ---------- Arguments ----------
const idOf = (t, re) => t?.match(re)?.[1] || (ID.test(t || '') ? t : null);
const channelFrom = (guild, t) => {
  const id = idOf(t, /^<#(\d+)>$/);
  return id ? guild.channels.cache.get(id) || null : null;
};
const roleFrom = (guild, t) => {
  if (!t) return null;
  const id = idOf(t, /^<@&(\d+)>$/);
  if (id && guild.roles.cache.has(id)) return guild.roles.cache.get(id);
  const name = t.toLowerCase().replace(/^@/, '').trim();
  if (!name) return null;
  const exact = guild.roles.cache.find((r) => r.name.toLowerCase() === name && r.id !== guild.id);
  if (exact) return exact;
  // Nom partiel : seulement s'il ne désigne qu'un seul rôle (ex : « VIP » pour « VIP Gold »).
  const close = guild.roles.cache.filter((r) => r.id !== guild.id && r.name.toLowerCase().includes(name));
  return close.size === 1 ? close.first() : null;
};
const memberFrom = async (guild, t) => {
  const id = idOf(t, /^<@!?(\d+)>$/);
  return id ? guild.members.fetch(id).catch(() => null) : null;
};

// [@membre/rôle] [salon] dans n'importe quel ordre ; par défaut @everyone et le salon actuel.
// Un nom de rôle avec des espaces (« VIP Gold ») est reconnu en prenant tous les mots restants.
async function targetAndChannel(message, args, { channel = true } = {}) {
  const { guild } = message;
  let target = null;
  let chan = null;
  const tokens = [...args];
  const everyone = ['@everyone', 'everyone', 'tous', 'toutlemonde'];
  while (tokens.length) {
    const t = tokens[0];
    const c = channel && !chan && channelFrom(guild, t);
    if (c) { chan = c; tokens.shift(); continue; }
    if (!target) {
      if (everyone.includes(t.toLowerCase())) { target = guild.roles.everyone; tokens.shift(); continue; }
      const m = await memberFrom(guild, t);
      if (m) { target = m; tokens.shift(); continue; }
      const r = roleFrom(guild, t);
      if (r) {
        // Nom complet avec des espaces (« VIP Gold ») : on prend tout ce qui reste
        const full = tokens.length > 1 ? roleFrom(guild, tokens.join(' ')) : null;
        if (full && full.id === r.id) { target = full; tokens.length = 0; continue; }
        target = r; tokens.shift(); continue;
      }
      if (tokens.length > 1) {
        const multi = roleFrom(guild, tokens.join(' '));
        if (multi) { target = multi; tokens.length = 0; continue; }
      }
    }
    stop(`Argument non reconnu : \`${t.slice(0, 50)}\``);
  }
  return { target: target || guild.roles.everyone, channel: chan || message.channel };
}
const show = (target) => (target.id === target.guild.id ? '@everyone' : `${target}`);

// ---------- Hiérarchie ----------
const elevated = (message) => isBotOwner(message.author) || isBotBuyer(message.author) || message.author.id === message.guild.ownerId;
function checkRole(message, role) {
  if (!role) stop('Rôle introuvable.');
  if (role.id === message.guild.id || role.managed) stop('Ce rôle ne peut pas être géré.');
  if (!role.editable) stop(`Mon rôle n'est pas assez haut pour gérer **${role.name}**.`);
  if (!elevated(message) && message.member.roles.highest.position <= role.position) stop(`Ton rôle doit être supérieur à **${role.name}**.`);
  return role;
}
function checkAutoRole(message, role) {
  checkRole(message, role);
  if (role.permissions.any(DANGEROUS)) stop(`**${role.name}** a des permissions sensibles : il ne peut pas être attribué automatiquement.`);
  return role;
}
function checkMember(message, member) {
  if (!member) stop('Membre introuvable.');
  if (!elevated(message) && member.id !== message.author.id
    && member.roles.highest.position >= message.member.roles.highest.position) stop('Ce membre a un rôle supérieur ou égal au tien.');
  return member;
}

// ---------- Permissions de salons ----------
const manageable = (guild) => [...guild.channels.cache.values()].filter((c) => !c.isThread() && c.permissionOverwrites && c.manageable);

async function setPerms(channel, target, perms, author) {
  const ch = channel.isThread() ? channel.parent : channel;
  if (!ch?.permissionOverwrites) stop('Ce salon ne permet pas de modifier les permissions.');
  await ch.permissionOverwrites.edit(target, perms, { reason: `Commande de ${author.tag}` });
}

// Discord exige « Gérer les rôles » pour modifier les permissions d'un salon (même pour @everyone).
function checkOverwrites(message) {
  const me = message.guild.members?.me;
  if (!me) return;
  const perms = typeof me.permissionsIn === 'function' ? me.permissionsIn(message.channel) : me.permissions;
  if (perms && !perms.has(P.ManageRoles) && !perms.has(P.Administrator)) {
    stop("Il me faut la permission « Gérer les rôles » pour changer les permissions des salons.");
  }
}

async function setEverywhere(message, args, perms, done) {
  const { target } = await targetAndChannel(message, args, { channel: false });
  checkOverwrites(message);
  await message.channel.sendTyping().catch(() => {});
  const list = manageable(message.guild);
  if (!list.length) stop("Aucun salon ne peut être modifié : il me faut « Gérer les salons ».");
  let why = null;
  const n = await ensemble(list, async (ch) => {
    try { await ch.permissionOverwrites.edit(target, perms, { reason: `Commande de ${message.author.tag}` }); }
    catch (e) { if (!why) why = e; throw e; }
  });
  if (!n) stop(`Aucun salon n’a pu être changé${why ? ` : ${friendlyError(why)}` : ''}. Vérifie que j’ai « Gérer les rôles » et « Gérer les salons ».`);
  return say(message, `${done} pour ${show(target)} : **${n}/${list.length}** salons`);
}

async function setOne(message, args, perms, done) {
  const { target, channel } = await targetAndChannel(message, args);
  await setPerms(channel, target, perms, message.author);
  return say(message, `${done} pour ${show(target)} dans <#${channel.isThread() ? channel.parentId : channel.id}>`);
}

// ---------- Listes add / remove / clear / list ----------
async function listCommand(message, args, { key, parse, fmt, title, usage, source = conf }) {
  const c = source(message.guild.id);
  const [action = 'list', raw] = args;
  if (action === 'list') return say(message, `**${title}**\n${c[key].map(fmt).join('\n') || 'Aucun'}`);
  if (action === 'clear') { c[key] = []; store.save(); return say(message, `${title} : liste vidée`); }
  if (action !== 'add' && action !== 'remove') stop(`Utilisation : \`${usage}\``);
  const id = parse(raw);
  if (!id) stop(`Utilisation : \`${usage}\``);
  c[key] = c[key].filter((x) => x !== id);
  if (action === 'add') c[key].push(id);
  store.save();
  return say(message, `${title} : ${fmt(id)} ${action === 'add' ? 'ajouté' : 'retiré'}`);
}
const roleList = (key, name, title, needManage = false, source = conf) => (message, args) => listCommand(message, args, {
  key, title, source,
  parse: (t) => {
    const role = roleFrom(message.guild, t);
    if (!role) return args[0] === 'remove' ? idOf(t, /^<@&(\d+)>$/) : null;
    if (needManage) checkAutoRole(message, role);
    else if (!elevated(message) && message.member.roles.highest.position <= role.position) stop(`Ton rôle doit être supérieur à **${role.name}**.`);
    return role.id;
  },
  fmt: (id) => `<@&${id}>`,
  usage: `${name} <add/remove/clear/list> <@role>`,
});
const channelList = (key, name, title) => (message, args) => listCommand(message, args, {
  key, title,
  parse: (t) => (t ? channelFrom(message.guild, t)?.id || (args[0] === 'remove' ? idOf(t, /^<#(\d+)>$/) : null) : message.channel.id),
  fmt: (id) => `<#${id}>`,
  usage: `${name} <add/remove/clear/list> [#salon]`,
});

// ---------- Commandes ----------
const COMMANDS = {};
const add = (name, perm, fn) => { COMMANDS[name] = { perm, fn }; };

// Salons
add('hideall', P.ManageChannels, (m, a) => setEverywhere(m, a, { ViewChannel: false }, 'Salons cachés'));
add('unhideall', P.ManageChannels, (m, a) => setEverywhere(m, a, { ViewChannel: null }, 'Salons affichés'));
add('lockall', P.ManageChannels, (m, a) => setEverywhere(m, a, { SendMessages: false, SendMessagesInThreads: false }, 'Salons fermés'));
add('unlockall', P.ManageChannels, (m, a) => setEverywhere(m, a, { SendMessages: null, SendMessagesInThreads: null }, 'Salons rouverts'));
add('lockreact', P.ManageChannels, (m, a) => setOne(m, a, { AddReactions: false }, 'Réactions bloquées'));
add('unlockreact', P.ManageChannels, (m, a) => setOne(m, a, { AddReactions: null }, 'Réactions débloquées'));
add('permpic', P.ManageChannels, (m, a) => setOne(m, a, { AttachFiles: true, EmbedLinks: true }, 'Envoi de photos autorisé'));
add('unpermpic', P.ManageChannels, (m, a) => setOne(m, a, { AttachFiles: null, EmbedLinks: null }, "Permission d'envoyer des photos retirée"));
add('permpicall', P.ManageChannels, (m, a) => setEverywhere(m, a, { AttachFiles: true, EmbedLinks: true }, 'Envoi de photos autorisé'));
add('unpermpicall', P.ManageChannels, (m, a) => setEverywhere(m, a, { AttachFiles: false, EmbedLinks: false }, 'Envoi de photos refusé'));

add('modchannel', P.ManageGuild, async (message, [action, raw]) => {
  const c = conf(message.guild.id);
  if (action === 'off') { c.modchannel = null; store.save(); return say(message, 'Salon de modération exclusif désactivé'); }
  if (action !== 'on') stop('Utilisation : `modchannel <on/off> [salon]`');
  const channel = raw ? channelFrom(message.guild, raw) : message.channel;
  if (!channel) stop('Salon introuvable.');
  c.modchannel = channel.id;
  store.save();
  return say(message, `Les commandes de modération ne fonctionnent plus que dans <#${channel.id}>`);
});

add('norenew', P.ManageChannels, channelList('norenew', 'norenew', 'Salons protégés contre le renew'));
add('piconly', P.ManageChannels, channelList('piconly', 'piconly', 'Salons à selfie (photos uniquement)'));

add('sync', P.ManageChannels, async (message, [what = 'channel', raw]) => {
  const { guild } = message;
  const reason = `Sync par ${message.author.tag}`;
  if (what === 'muterole') {
    const id = store.peek(guild.id, 'moderation')?.muteRoleId;
    const role = (id && guild.roles.cache.get(id)) || guild.roles.cache.find((r) => ['muet', 'muted', 'mute'].includes(r.name.toLowerCase()));
    if (!role) stop('Aucun rôle muet sur ce serveur.');
    const n = await ensemble(manageable(guild), (ch) => ch.permissionOverwrites.edit(role, { SendMessages: false, Connect: false, AddReactions: false, Speak: false }, { reason }));
    return say(message, `Rôle muet synchronisé sur **${n}** salons`);
  }
  let targets;
  const given = raw ? channelFrom(guild, raw) || guild.channels.cache.get(raw) : null;
  if (raw && !given) stop('Salon ou catégorie introuvable.');
  if (what === 'all') targets = manageable(guild).filter((c) => c.parent);
  else if (what === 'category') {
    const ref = given || message.channel;
    const category = ref.type === ChannelType.GuildCategory ? ref : (ref.isThread() ? ref.parent?.parent : ref.parent);
    if (!category) stop('Aucune catégorie trouvée.');
    targets = manageable(guild).filter((c) => c.parentId === category.id);
  } else {
    const ch = what === 'channel' ? given || message.channel : channelFrom(guild, what);
    if (!ch) stop('Utilisation : `sync [channel/category/all/muterole]`');
    if (!ch.parent || ch.isThread() || !ch.manageable) stop('Ce salon ne peut pas être synchronisé (pas de catégorie ou permission manquante).');
    targets = [ch];
  }
  const n = await ensemble(targets, (ch) => ch.lockPermissions());
  return say(message, `**${n}/${targets.length}** salon(s) synchronisé(s)`);
});

add('autothread', P.ManageChannels, async (message, [action = 'list', raw]) => {
  const c = conf(message.guild.id);
  if (action === 'list') return say(message, `**Salons autothread**\n${Object.keys(c.autothread).map((id) => `<#${id}>`).join('\n') || 'Aucun'}`);
  if (action === 'clear') { c.autothread = {}; store.save(); return say(message, 'Autothread désactivé partout'); }
  const channel = raw ? channelFrom(message.guild, raw) : message.channel;
  const id = channel?.id || idOf(raw, /^<#(\d+)>$/);
  if (action === 'add') {
    if (channel?.type !== ChannelType.GuildText && channel?.type !== ChannelType.GuildAnnouncement) stop('Choisis un salon textuel.');
    c.autothread[id] ??= { message: '' };
  } else if (action === 'remove' && id) delete c.autothread[id];
  else stop('Utilisation : `autothread <add/remove/list/clear> [#salon]`');
  store.save();
  return say(message, `Autothread ${action === 'add' ? 'activé' : 'désactivé'} dans <#${id}>`);
});

add('threadmessage', P.ManageChannels, async (message, [raw, action, ...text]) => {
  const c = conf(message.guild.id);
  const channel = channelFrom(message.guild, raw);
  if (!channel || !['set', 'clear'].includes(action)) stop('Utilisation : `threadmessage <#salon> <set/clear> [message]`');
  if (!c.autothread[channel.id]) stop("Ce salon n'est pas un salon autothread (voir `autothread add`).");
  const value = action === 'set' ? text.join(' ').slice(0, 1900) : '';
  if (action === 'set' && !value) stop('Écris le message à envoyer.');
  c.autothread[channel.id].message = value;
  store.save();
  return say(message, `Message des threads de <#${channel.id}> ${action === 'set' ? 'enregistré' : 'supprimé'}`);
});

// Rôles
async function memberAndRole(message, args) {
  const member = checkMember(message, await memberFrom(message.guild, args[0]));
  const role = checkRole(message, roleFrom(message.guild, args.slice(1).join(' ')));
  return { member, role };
}

add('addrole', P.ManageRoles, async (message, args) => {
  const { member, role } = await memberAndRole(message, args);
  const rc = conf(message.guild.id);
  if (rc.antiaddrole.includes(role.id)) stop(`**${role.name}** ne peut pas être ajouté via cette commande.`);
  if (rc.protectrole.includes(role.id) && !wlAllowed(member, rc.wl)) stop(`**${role.name}** est un rôle protégé et ${member} n'est pas dans la whitelist.`);
  await member.roles.add(role, `Addrole par ${message.author.tag}`);
  return say(message, `${role} ajouté à ${member}`);
});
add('delrole', P.ManageRoles, async (message, args) => {
  const { member, role } = await memberAndRole(message, args);
  if (conf(message.guild.id).antidelrole.includes(role.id)) stop(`**${role.name}** ne peut pas être retiré via cette commande.`);
  await member.roles.remove(role, `Delrole par ${message.author.tag}`);
  return say(message, `${role} retiré à ${member}`);
});
add('antiaddrole', P.Administrator, roleList('antiaddrole', 'antiaddrole', "Rôles impossibles à ajouter"));
add('antibanrole', P.Administrator, roleList('antibanrole', 'antibanrole', 'Rôles protégés contre les bans'));
add('antidelrole', P.Administrator, roleList('antidelrole', 'antidelrole', 'Rôles impossibles à retirer'));
add('noderank', P.Administrator, roleList('noderank', 'noderank', 'Rôles conservés en cas de derank'));
add('roleboosters', P.Administrator, roleList('autoboost', 'roleboosters', 'Rôles des boosters', true));

// Rôle protégé : retiré tout de suite à tout membre hors whitelist qui le reçoit.
add('protectrole', P.ManageRoles, async (message, args) => {
  const c = conf(message.guild.id);
  const usage = 'Utilisation : `protectrole <@rôle>` · `protectrole remove <@rôle>` · `protectrole list` · `protectrole clear`';
  const known = ['add', 'remove', 'del', 'list', 'clear'];
  const first = String(args[0] || '').toLowerCase();
  const action = known.includes(first) ? (first === 'del' ? 'remove' : first) : 'add';
  const rest = known.includes(first) ? args.slice(1) : args;
  const liste = () => c.protectrole.map((id) => `<@&${id}>`).join('\n') || 'Aucun';
  if (action === 'list' || (action === 'add' && !args.length)) {
    return say(message, `**Rôles protégés**\n${liste()}\n\n-# Tout membre hors whitelist qui reçoit un rôle protégé le perd tout de suite. Gère la whitelist avec \`wl add @membre\`.`);
  }
  if (action === 'clear') {
    c.protectrole = [];
    store.save();
    return say(message, 'Tous les rôles protégés sont retirés');
  }
  const raw = rest.join(' ').trim();
  if (!raw) stop(usage);
  const role = roleFrom(message.guild, raw);
  if (action === 'add') {
    const checked = checkRole(message, role);
    if (c.protectrole.includes(checked.id)) return say(message, `${checked} est déjà protégé`);
    c.protectrole.push(checked.id);
    store.save();
    return say(message, `${checked} est maintenant protégé : un membre hors whitelist qui le reçoit le perd tout de suite.\nAjoute des membres avec \`wl add @membre\`.`);
  }
  const id = role?.id || idOf(raw, /^<@&(\d+)>$/);
  if (!id || !c.protectrole.includes(id)) stop("Ce rôle n'est pas dans la liste des rôles protégés.");
  c.protectrole = c.protectrole.filter((x) => x !== id);
  store.save();
  return say(message, `${role ? role.toString() : `<@&${id}>`} n'est plus protégé`);
});

// Whitelist des rôles protégés (comme le bypass, mais pour +protectrole).
add('wl', P.ManageRoles, async (message, args) => {
  const c = conf(message.guild.id);
  const usage = 'Utilisation : `wl add @membre` · `wl remove @membre` · `wl list` · `wl clear`';
  const known = ['add', 'remove', 'del', 'list', 'clear'];
  const first = String(args[0] || '').toLowerCase();
  const action = known.includes(first) ? (first === 'del' ? 'remove' : first) : (first ? 'add' : 'list');
  const raw = (known.includes(first) ? args.slice(1) : args).join(' ').trim();
  if (action === 'list') {
    return say(message, `**Whitelist des rôles protégés**\n${c.wl.map((id) => `<@${id}>`).join('\n') || 'Aucun'}\n\n-# Le propriétaire du serveur et les owners du bot peuvent toujours garder les rôles protégés.`);
  }
  if (action === 'clear') {
    c.wl = [];
    store.save();
    return say(message, 'Whitelist des rôles protégés vidée');
  }
  const id = idOf(raw, /^<@!?(\d+)>$/);
  if (!id) stop(usage);
  if (action === 'add') {
    if (c.wl.includes(id)) return say(message, `<@${id}> est déjà dans la whitelist des rôles protégés`);
    c.wl.push(id);
    store.save();
    return say(message, `<@${id}> est dans la whitelist : il peut garder les rôles protégés`);
  }
  if (!c.wl.includes(id)) return say(message, `<@${id}> n'est pas dans la whitelist des rôles protégés`);
  c.wl = c.wl.filter((x) => x !== id);
  store.save();
  return say(message, `<@${id}> n'est plus dans la whitelist des rôles protégés`);
});

// La liste est enregistrée sous la clé lue par src/autorole.js
const autoroleConf = (guildId) => {
  const c = store.get(guildId, require('./autorole').KEY, { roles: [] });
  c.roles = Array.isArray(c.roles) ? c.roles : [];
  return c;
};
add('autoroles', P.Administrator, roleList('roles', 'autoroles', 'Rôles donnés aux nouveaux membres', true, autoroleConf));

add('createrole', P.ManageRoles, async (message, args) => {
  const name = args.join(' ').slice(0, 100);
  if (!name) stop('Utilisation : `createrole <nom>`');
  const role = await message.guild.roles.create({ name, permissions: [], reason: `Createrole par ${message.author.tag}` });
  return say(message, `Rôle créé : ${role}`);
});
add('deleterole', P.ManageRoles, async (message, args) => {
  const role = checkRole(message, roleFrom(message.guild, args.join(' ')));
  const { name } = role;
  await role.delete(`Deleterole par ${message.author.tag}`);
  return say(message, `Rôle **${name}** supprimé`);
});

function editPanel(role, userId) {
  const btn = (action, label) => new ButtonBuilder().setCustomId(`er_${action}:${userId}:${role.id}`).setLabel(label).setStyle(ButtonStyle.Secondary);
  return view(
    `## ⚙️ Modifier un rôle\nRôle : ${role}\nNom : **${role.name}**\nCouleur : \`${role.hexColor}\`\nAffiché séparément : **${role.hoist ? 'oui' : 'non'}**\nMentionnable : **${role.mentionable ? 'oui' : 'non'}**`,
    [new ActionRowBuilder().addComponents(btn('name', 'Nom'), btn('color', 'Couleur'), btn('hoist', 'Séparé'), btn('mention', 'Mentionnable'))],
  );
}
add('editrole', P.ManageRoles, async (message, args) => {
  const role = checkRole(message, roleFrom(message.guild, args.join(' ')));
  return message.channel.send(editPanel(role, message.author.id));
});

add('nickrole', P.Administrator, async (message, [action = 'list', ...rest]) => {
  const c = conf(message.guild.id);
  const usage = 'Utilisation : `nickrole <add/remove/clear/list> [texte] [@role]`';
  if (action === 'list') return say(message, `**Rôles selon le pseudo**\n${c.nick.map((n) => `\`${n.text}\` → <@&${n.role}>`).join('\n') || `Aucun\n-# ${usage}`}`);
  if (action === 'clear') { c.nick = []; store.save(); return say(message, 'Nickrole : liste vidée'); }
  if (action === 'add') {
    const role = checkAutoRole(message, roleFrom(message.guild, rest.pop()));
    const text = rest.join(' ').toLowerCase().replace(/`/g, '');
    if (!text) stop(usage);
    c.nick = c.nick.filter((n) => n.text !== text).concat({ text, role: role.id });
    store.save();
    return say(message, `Les membres avec \`${text}\` dans leur pseudo recevront ${role}`);
  }
  if (action !== 'remove' || !rest.length) stop(usage);
  const text = rest.join(' ').toLowerCase();
  c.nick = c.nick.filter((n) => n.text !== text);
  store.save();
  return say(message, `\`${text.replace(/`/g, '')}\` retiré du nickrole`);
});

add('limitrole', P.Administrator, async (message, [action = 'list', ...rest]) => {
  const c = conf(message.guild.id);
  const usage = 'Utilisation : `limitrole <add/remove/clear/list> [rôle] [nombre]`';
  if (action === 'list') return say(message, `**Rôles limités**\n${Object.entries(c.limits).map(([id, n]) => `<@&${id}> : ${n} membre(s)`).join('\n') || 'Aucun'}`);
  if (action === 'clear') { c.limits = {}; store.save(); return say(message, 'Toutes les limites sont retirées'); }
  if (action === 'add') {
    const max = Number(rest.pop());
    const role = checkRole(message, roleFrom(message.guild, rest.join(' ')));
    if (!Number.isInteger(max) || max < 1) stop(usage);
    c.limits[role.id] = max;
    store.save();
    return say(message, `${role} limité à **${max}** membre(s)`);
  }
  const role = roleFrom(message.guild, rest.join(' '));
  if (action !== 'remove' || !role) stop(usage);
  delete c.limits[role.id];
  store.save();
  return say(message, `Limite retirée pour ${role}`);
});

add('rolesave', P.Administrator, async (message, [arg]) => {
  const c = conf(message.guild.id);
  if (arg === 'on' || arg === 'off') {
    c.rolesave = arg === 'on';
    if (!c.rolesave) c.saved = {};
    store.save();
    return say(message, `Sauvegarde des rôles ${c.rolesave ? 'activée' : 'désactivée'}`);
  }
  const id = idOf(arg, /^<@!?(\d+)>$/);
  if (id) return say(message, `**Rôles sauvegardés de <@${id}>**\n${(c.saved[id] || []).map((r) => `<@&${r}>`).join(' ') || 'Aucun'}`);
  return say(message, `Sauvegarde des rôles : **${c.rolesave ? 'activée' : 'désactivée'}**\n-# rolesave on/off · rolesave @membre`);
});

add('temprole', P.ManageRoles, async (message, args) => {
  const c = conf(message.guild.id);
  if (args[0] === 'list') {
    return say(message, `**Rôles temporaires**\n${c.temp.map((t) => `<@${t.user}> · <@&${t.role}> · fin <t:${Math.floor(t.until / 1000)}:R>`).join('\n') || 'Aucun'}`);
  }
  const usage = 'Utilisation : `temprole <@user/ID> <@role> <durée (s/m/h/j)>` ou `temprole list`';
  if (args.length < 3) stop(usage);
  const ms = parseDuration(args[args.length - 1]);
  if (!ms || ms > 365 * 86400000) stop(usage);
  const { member, role } = await memberAndRole(message, args.slice(0, -1));
  const rc = conf(message.guild.id);
  if (rc.antiaddrole.includes(role.id)) stop(`**${role.name}** ne peut pas être ajouté via cette commande.`);
  if (rc.protectrole.includes(role.id) && !wlAllowed(member, rc.wl)) stop(`**${role.name}** est un rôle protégé et ${member} n'est pas dans la whitelist.`);
  await member.roles.add(role, `Temprole par ${message.author.tag}`);
  c.temp = c.temp.filter((t) => !(t.user === member.id && t.role === role.id)).concat({ user: member.id, role: role.id, until: Date.now() + ms });
  store.save();
  return say(message, `${role} ajouté à ${member} pendant **${fmtDuration(ms)}**`);
});
add('untemprole', P.ManageRoles, async (message, args) => {
  const { member, role } = await memberAndRole(message, args);
  const c = conf(message.guild.id);
  if (!c.temp.some((t) => t.user === member.id && t.role === role.id)) stop("Ce membre n'a pas ce rôle temporaire.");
  await member.roles.remove(role, `Untemprole par ${message.author.tag}`);
  c.temp = c.temp.filter((t) => !(t.user === member.id && t.role === role.id));
  store.save();
  return say(message, `Rôle temporaire ${role} retiré à ${member}`);
});

async function run(message, cmd, args) {
  const { perm, fn } = COMMANDS[cmd];
  if (!hasPerm(message.member, message.author, [perm])) return say(message, "Tu n'as pas la permission d'utiliser cette commande.");
  try { return await fn(message, args); } catch (e) {
    if (!(e instanceof UserError)) console.error(`[+${cmd}]`, e);
    return say(message, e instanceof UserError ? e.message : friendlyError(e)).catch(() => {});
  }
}

// ---------- Panneau editrole ----------
async function onInteraction(i) {
  const [head, userId, roleId] = i.customId.split(':');
  const deny = (content) => i.reply(ephemeral(content));
  if (i.user.id !== userId) return deny("Ce menu ne t'appartient pas.");
  const role = i.guild.roles.cache.get(roleId);
  if (!role) return deny('Rôle introuvable.');
  try { checkRole({ guild: i.guild, member: i.member, author: i.user }, role); } catch (e) { return deny(e.message); }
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
    const value = i.fields.getTextInputValue('value').trim();
    if (action === 'mname') await role.setName(value, reason);
    else {
      const color = parseColor(value);
      if (color === null) return i.followUp(ephemeral('Couleur invalide (ex : #5865F2).'));
      await role.edit({ colors: { primaryColor: color }, reason });
    }
  }
  return i.editReply(editPanel(i.guild.roles.cache.get(roleId), userId));
}

// ---------- Contrôles utilisés par le reste du bot ----------
const hasAny = (member, ids) => ids.some((id) => member.roles.cache.has(id));
const banProtected = (member) => !!peek(member.guild.id) && hasAny(member, conf(member.guild.id).antibanrole);
const renewProtected = (channel) => !!peek(channel.guild.id)?.norenew.includes(channel.id);
const keptOnDerank = (guildId) => peek(guildId)?.noderank || [];

// Whitelist des rôles protégés : propriétaire du serveur, bot, owners/buyers du bot et membres de +wl.
function wlAllowed(member, wl) {
  const guild = member.guild;
  if (!guild) return true;
  if (member.id === guild.ownerId || member.id === guild.client?.user?.id) return true;
  if (isBotOwner(member.user) || isBotBuyer(member.user)) return true;
  return Array.isArray(wl) && wl.includes(member.id);
}

// Retire les rôles protégés que porte un membre hors whitelist.
async function dropProtected(member, c) {
  if (!c.protectrole?.length || wlAllowed(member, c.wl)) return;
  for (const id of c.protectrole) {
    if (!member.roles.cache.has(id)) continue;
    const role = member.roles.cache.get(id);
    if (!role?.editable) continue;
    await member.roles.remove(id, 'Rôle protégé : membre hors whitelist').catch(() => {});
  }
}

// Renvoie true si la commande de modération doit être ignorée dans ce salon
async function wrongModChannel(message, cmd) {
  const id = peek(message.guild.id)?.modchannel;
  if (!id || cmd === 'modchannel' || message.channel.id === id || !message.guild.channels.cache.has(id)) return false;
  const moderation = COMMANDS[cmd] || ['jail', 'unjail'].includes(cmd) || require('./slash').defs[cmd]?.category === 'moderation';
  if (!moderation || elevated(message)) return false;
  await say(message, `Les commandes de modération s'utilisent dans <#${id}>`).catch(() => {});
  return true;
}

// Salons à selfie et autothread ; renvoie true si le message a été supprimé
async function onMessage(message) {
  if (!message.guild || message.system) return false;
  const c = peek(message.guild.id);
  if (!c) return false;
  if (c.piconly.includes(message.channel.id) && !message.author.bot) {
    const photo = message.attachments.some((a) => a.contentType?.startsWith('image/'));
    if (!photo && !message.member?.permissions.has(P.ManageMessages)) {
      await message.delete().catch(() => {});
      return true;
    }
  }
  const thread = c.autothread[message.channel.id];
  if (thread && !message.author.bot) {
    const name = (message.content.replace(/<[^>]+>/g, '').trim() || `Fil de ${message.author.username}`).slice(0, 90);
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
  const c = peek(member.guild.id);
  if (!c || member.user.bot) return;
  const names = [member.displayName, member.user.username].join('\n').toLowerCase();
  for (const n of c.nick) if (names.includes(n.text)) await give(member, n.role, 'Nickrole');
}

async function onJoin(member) {
  const c = peek(member.guild.id);
  if (!c) return;
  if (c.rolesave) for (const id of c.saved[member.id] || []) await give(member, id, 'Rolesave');
  for (const t of c.temp) if (t.user === member.id && t.until > Date.now()) await give(member, t.role, 'Temprole');
  await dropProtected(member, c);
  await syncNick(member);
}

function onLeave(member) {
  const c = peek(member.guild.id);
  if (!c?.rolesave || member.partial || member.user.bot) return;
  c.saved[member.id] = member.roles.cache.filter((r) => r.id !== member.guild.id && !r.managed).map((r) => r.id);
  store.save();
}

async function onUpdate(oldMember, member) {
  const c = peek(member.guild.id);
  if (!c) return;
  await dropProtected(member, c);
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
  const mine = timer = setInterval(() => {
    if (!client.token || client.ws?.destroyed) return clearInterval(mine); // bot arrêté ou relancé
    tick();
  }, 15000);
}

module.exports = {
  COMMANDS: Object.keys(COMMANDS), run, onInteraction, onMessage, onJoin, onLeave, onUpdate, syncNick, start, sweep,
  banProtected, renewProtected, keptOnDerank, wrongModChannel, wlAllowed, dropProtected,
};
