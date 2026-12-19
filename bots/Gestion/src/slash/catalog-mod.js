const { ChannelType, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const {
  COLORS, store, payload, respond, ok, fail, note, hasModAccess,
  parseDuration, fmtDuration, requireTarget
} = require('../slash-core');
const logs = require('../logs');

const can = (i, perm = P.ModerateMembers) => hasModAccess(i.member, i.user, i.guildId, [perm]);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const reasonOf = (i, name = 'raison') => (i.options.getString(name) || '').trim().slice(0, 500) || null;

async function logAction(i, type, targetLabel, targetId, reason) {
  await logs.record(i.guild, {
    type,
    userId: targetId,
    moderatorId: i.user.id,
    reason: reason || '',
    title: `Modération : ${type}`,
    body: `**Action :** ${type}\n**Membre :** ${targetLabel}\n**Modérateur :** <@${i.user.id}>\n**Raison :** ${reason || 'Aucune raison fournie.'}`,
    color: COLORS.yellow
  });
}

function warningList(guildId) {
  const cur = store.peek(guildId, 'warnings') || {};
  return cur && typeof cur === 'object' ? structuredClone(cur) : {};
}

function muteOptions(required) {
  return b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à mute').setRequired(true))
    .addStringOption(o => o.setName('duree').setDescription(required ? 'Durée (ex: 10m, 2h, 1j)' : 'Durée (1h par défaut, ex: 10m, 2h, 1j)').setRequired(required))
    .addStringOption(o => o.setName('raison').setDescription('Raison du mute').setMaxLength(500));
}

async function doMute(i, rawDuration) {
  if (!can(i, P.ModerateMembers)) return deny(i);
  const user = i.options.getUser('membre');
  const member = await requireTarget(i, user);
  const reason = reasonOf(i) || 'Mute';
  const ms = parseDuration(rawDuration);
  if (!ms || ms < 1000) return fail(i, 'Durée invalide. Exemples : `10m`, `2h`, `1j`.');
  if (ms > 28 * 24 * 60 * 60 * 1000) return fail(i, 'La durée maximale d\'un mute est de 28 jours.');
  if (!member.moderatable) return fail(i, 'Je ne peux pas mute ce membre (rôle trop haut ou permissions insuffisantes).');
  let roleNote = '';
  const muteRoleId = store.peek(i.guildId, 'muterole')?.roleId;
  if (muteRoleId) {
    const role = i.guild.roles.cache.get(muteRoleId);
    if (role && role.editable && !role.managed) {
      await member.roles.add(role, reason).catch(() => {});
      roleNote = ` + <@&${role.id}>`;
    }
  }
  await member.timeout(ms, reason);
  await logAction(i, 'Mute', `<@${user.id}> (\`${user.tag}\`)`, user.id, `${reason} (${fmtDuration(ms)})`);
  return ok(i, 'Membre mute', `**Membre :** <@${user.id}>\n**Durée :** \`${fmtDuration(ms)}\`${roleNote}\n**Raison :** ${reason}`);
}

const defs = {};

defs.ban = {
  name: 'ban',
  description: 'Bannir un membre du serveur',
  category: 'mod',
  perms: P.BanMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à bannir').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison du bannissement').setMaxLength(500))
    .addIntegerOption(o => o.setName('jours_messages').setDescription('Supprimer ses messages des N derniers jours (0 à 7)').setMinValue(0).setMaxValue(7)),
  execute: async i => {
    if (!can(i, P.BanMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    if (!member.bannable) return fail(i, 'Je ne peux pas bannir ce membre (rôle trop haut ou permissions insuffisantes).');
    const reason = reasonOf(i) || 'Bannissement';
    const days = i.options.getInteger('jours_messages') ?? 0;
    await i.guild.members.ban(user.id, { deleteMessageSeconds: days * 86400, reason });
    await logAction(i, 'Ban', `<@${user.id}> (\`${user.tag}\`)`, user.id, reason);
    return ok(i, 'Membre banni', `**Membre :** ${user.tag} (\`${user.id}\`)\n**Raison :** ${reason}`);
  }
};

defs.unban = {
  name: 'unban',
  description: 'Débannir un utilisateur par son identifiant',
  category: 'mod',
  perms: P.BanMembers,
  options: b => b
    .addStringOption(o => o.setName('utilisateur').setDescription('ID de l\'utilisateur banni').setRequired(true).setMaxLength(25))
    .addStringOption(o => o.setName('raison').setDescription('Raison du débannissement').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.BanMembers)) return deny(i);
    const id = i.options.getString('utilisateur').trim().replace(/[<@!>]/g, '');
    if (!/^\d{17,20}$/.test(id)) return fail(i, 'Identifiant utilisateur invalide.');
    const ban = await i.guild.bans.fetch(id).catch(() => null);
    if (!ban) return fail(i, 'Cet utilisateur n\'est pas banni.');
    const reason = reasonOf(i) || 'Débannissement';
    await i.guild.members.unban(id, reason);
    await logAction(i, 'Unban', `${ban.user.tag} (\`${id}\`)`, id, reason);
    return ok(i, 'Utilisateur débanni', `**Utilisateur :** ${ban.user.tag} (\`${id}\`)\n**Raison :** ${reason}`);
  }
};

defs.kick = {
  name: 'kick',
  description: 'Expulser un membre du serveur',
  category: 'mod',
  perms: P.KickMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à expulser').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison de l\'expulsion').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.KickMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    if (!member.kickable) return fail(i, 'Je ne peux pas expulser ce membre (rôle trop haut ou permissions insuffisantes).');
    const reason = reasonOf(i) || 'Expulsion';
    await member.kick(reason);
    await logAction(i, 'Kick', `<@${user.id}> (\`${user.tag}\`)`, user.id, reason);
    return ok(i, 'Membre expulsé', `**Membre :** ${user.tag} (\`${user.id}\`)\n**Raison :** ${reason}`);
  }
};

defs.mute = {
  name: 'mute',
  description: 'Mute un membre pendant une durée (exclusion + rôle de mute)',
  category: 'mod',
  perms: P.ModerateMembers,
  options: muteOptions(false),
  execute: i => doMute(i, i.options.getString('duree') || '1h')
};

defs.tempmute = {
  name: 'tempmute',
  description: 'Mute temporairement un membre avec une durée précise',
  category: 'mod',
  perms: P.ModerateMembers,
  options: muteOptions(true),
  execute: i => doMute(i, i.options.getString('duree'))
};

defs.unmute = {
  name: 'unmute',
  description: 'Retirer le mute d\'un membre',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à unmute').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    const reason = reasonOf(i) || 'Unmute';
    if (member.isCommunicationDisabled?.()) await member.timeout(null, reason).catch(() => {});
    const muteRoleId = store.peek(i.guildId, 'muterole')?.roleId;
    if (muteRoleId && member.roles.cache.has(muteRoleId)) await member.roles.remove(muteRoleId, reason).catch(() => {});
    await logAction(i, 'Unmute', `<@${user.id}> (\`${user.tag}\`)`, user.id, reason);
    return ok(i, 'Membre unmute', `**Membre :** <@${user.id}>\n**Raison :** ${reason}`);
  }
};

defs.warn = {
  name: 'warn',
  description: 'Avertir un membre',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à avertir').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison de l\'avertissement').setRequired(true).setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    await requireTarget(i, user, { hierarchy: false });
    const reason = reasonOf(i) || 'Aucune raison';
    const all = warningList(i.guildId);
    const list = Array.isArray(all[user.id]) ? all[user.id] : [];
    const warn = { id: Math.random().toString(36).slice(2, 7).toUpperCase(), reason, by: i.user.id, at: Date.now() };
    list.push(warn);
    all[user.id] = list;
    store.set(i.guildId, 'warnings', all);
    await user.send(payload({
      title: 'Avertissement',
      body: `Tu as reçu un avertissement sur **${i.guild.name}**.\n**Raison :** ${reason}\n**Total :** ${list.length} avertissement(s)`,
      color: COLORS.yellow
    })).catch(() => {});
    await logAction(i, 'Warn', `<@${user.id}> (\`${user.tag}\`)`, user.id, reason);
    return ok(i, 'Avertissement enregistré', `**Membre :** <@${user.id}>\n**Raison :** ${reason}\n**Total :** ${list.length}`);
  }
};

defs.warnings = {
  name: 'warnings',
  description: 'Afficher les avertissements d\'un membre',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre (vous par défaut)')),
  execute: i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre') || i.user;
    const list = warningList(i.guildId)[user.id] || [];
    if (!list.length) return note(i, `Avertissements de ${user.username}`, '*Aucun avertissement.*');
    return note(i, `Avertissements de ${user.username} (${list.length})`, list.map((w, n) =>
      `**${n + 1}.** ${w.reason} — <@${w.by}> <t:${Math.floor(w.at / 1000)}:R>`
    ).join('\n'));
  }
};

defs.unwarn = {
  name: 'unwarn',
  description: 'Retirer un avertissement à un membre',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre concerné').setRequired(true))
    .addIntegerOption(o => o.setName('numero').setDescription('Numéro de l\'avertissement (voir /warnings)').setRequired(true).setMinValue(1)),
  execute: i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const n = i.options.getInteger('numero');
    const all = warningList(i.guildId);
    const list = Array.isArray(all[user.id]) ? all[user.id] : [];
    if (!list.length) return fail(i, 'Ce membre n\'a aucun avertissement.');
    if (n > list.length) return fail(i, `Numéro invalide (le membre a ${list.length} avertissement(s)).`);
    const [removed] = list.splice(n - 1, 1);
    all[user.id] = list;
    store.set(i.guildId, 'warnings', all);
    return ok(i, 'Avertissement retiré', `**Membre :** <@${user.id}>\n**Avertissement retiré :** ${removed.reason}\n**Restants :** ${list.length}`);
  }
};

defs.clearwarnings = {
  name: 'clearwarnings',
  description: 'Supprimer tous les avertissements d\'un membre',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre concerné').setRequired(true)),
  execute: i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const all = warningList(i.guildId);
    const count = (all[user.id] || []).length;
    delete all[user.id];
    store.set(i.guildId, 'warnings', all);
    return ok(i, 'Avertissements supprimés', `**Membre :** <@${user.id}>\n**Avertissements supprimés :** ${count}`);
  }
};

defs.clear = {
  name: 'clear',
  description: 'Supprimer les derniers messages du salon',
  category: 'mod',
  perms: P.ManageMessages,
  options: b => b.addIntegerOption(o => o.setName('nombre').setDescription('Nombre de messages (1 à 100)').setRequired(true).setMinValue(1).setMaxValue(100)),
  execute: async i => {
    if (!can(i, P.ManageMessages)) return deny(i);
    if (typeof i.channel.bulkDelete !== 'function') return fail(i, 'Cette commande ne fonctionne que dans un salon textuel.');
    const n = i.options.getInteger('nombre');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const messages = await i.channel.messages.fetch({ limit: n });
    if (!messages.size) return fail(i, 'Aucun message à supprimer.');
    const deleted = await i.channel.bulkDelete(messages, true);
    return ok(i, 'Messages supprimés', `${deleted.size} message(s) supprimé(s).`);
  }
};

defs.purge = {
  name: 'purge',
  description: 'Supprimer les messages récents d\'un membre',
  category: 'mod',
  perms: P.ManageMessages,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre dont supprimer les messages').setRequired(true))
    .addIntegerOption(o => o.setName('nombre').setDescription('Nombre de messages à analyser (1 à 100)').setRequired(true).setMinValue(1).setMaxValue(100)),
  execute: async i => {
    if (!can(i, P.ManageMessages)) return deny(i);
    if (typeof i.channel.bulkDelete !== 'function') return fail(i, 'Cette commande ne fonctionne que dans un salon textuel.');
    const user = i.options.getUser('membre');
    const n = i.options.getInteger('nombre');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const messages = await i.channel.messages.fetch({ limit: n });
    const filtered = messages.filter(m => m.author.id === user.id);
    if (!filtered.size) return fail(i, `Aucun message de <@${user.id}> dans les ${n} derniers messages.`);
    const deleted = await i.channel.bulkDelete(filtered, true);
    return ok(i, 'Messages supprimés', `${deleted.size} message(s) de <@${user.id}> supprimé(s).`);
  }
};

defs.slowmode = {
  name: 'slowmode',
  description: 'Définir le mode lent d\'un salon',
  category: 'mod',
  perms: P.ManageChannels,
  options: b => b
    .addIntegerOption(o => o.setName('secondes').setDescription('Délai en secondes (0 à 21600)').setRequired(true).setMinValue(0).setMaxValue(21600))
    .addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const sec = i.options.getInteger('secondes');
    const ch = i.options.getChannel('salon') || i.channel;
    if (typeof ch.setRateLimitPerUser !== 'function') return fail(i, 'Ce salon ne supporte pas le mode lent.');
    await ch.setRateLimitPerUser(sec, `Mode lent par ${i.user.tag}`);
    return ok(i, 'Mode lent mis à jour', `**Salon :** <#${ch.id}>\n**Délai :** ${sec === 0 ? 'désactivé' : `${sec}s`}`);
  }
};

defs.lock = {
  name: 'lock',
  description: 'Empêcher @everyone d\'écrire dans un salon',
  category: 'mod',
  perms: P.ManageChannels,
  options: b => b
    .addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const ch = i.options.getChannel('salon') || i.channel;
    const reason = reasonOf(i) || 'Verrouillage du salon';
    await ch.permissionOverwrites.edit(i.guild.id, { SendMessages: false }, { reason });
    return ok(i, 'Salon verrouillé', `<#${ch.id}> est maintenant fermé à l'écriture pour @everyone.`);
  }
};

defs.unlock = {
  name: 'unlock',
  description: 'Autoriser de nouveau @everyone à écrire dans un salon',
  category: 'mod',
  perms: P.ManageChannels,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const ch = i.options.getChannel('salon') || i.channel;
    await ch.permissionOverwrites.edit(i.guild.id, { SendMessages: null }, { reason: `Déverrouillage par ${i.user.tag}` });
    return ok(i, 'Salon déverrouillé', `<#${ch.id}> est de nouveau ouvert à l'écriture.`);
  }
};

defs.hide = {
  name: 'hide',
  description: 'Cacher un salon pour @everyone',
  category: 'mod',
  perms: P.ManageChannels,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const ch = i.options.getChannel('salon') || i.channel;
    await ch.permissionOverwrites.edit(i.guild.id, { ViewChannel: false }, { reason: `Salon caché par ${i.user.tag}` });
    return ok(i, 'Salon caché', `<#${ch.id}> est maintenant invisible pour @everyone.`);
  }
};

defs.unhide = {
  name: 'unhide',
  description: 'Rendre un salon visible pour @everyone',
  category: 'mod',
  perms: P.ManageChannels,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    const ch = i.options.getChannel('salon') || i.channel;
    await ch.permissionOverwrites.edit(i.guild.id, { ViewChannel: null }, { reason: `Salon rendu visible par ${i.user.tag}` });
    return ok(i, 'Salon rendu visible', `<#${ch.id}> est de nouveau visible pour @everyone.`);
  }
};

defs.nuke = {
  name: 'nuke',
  description: 'Recréer entièrement un salon (supprime et clone)',
  category: 'mod',
  perms: P.ManageChannels,
  options: b => b
    .addChannelOption(o => o.setName('salon').setDescription('Salon à recréer (celui-ci par défaut)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addBooleanOption(o => o.setName('confirmer').setDescription('Confirmer la suppression du salon').setRequired(true)),
  execute: async i => {
    if (!can(i, P.ManageChannels)) return deny(i);
    if (!i.options.getBoolean('confirmer')) return fail(i, 'Utilise `confirmer:true` pour confirmer la recréation du salon.');
    const ch = i.options.getChannel('salon') || i.channel;
    if (typeof ch.clone !== 'function') return fail(i, 'Ce salon ne peut pas être recréé.');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const created = await ch.clone({ reason: `Nuke par ${i.user.tag}` });
    await ch.delete(`Nuke par ${i.user.tag}`).catch(() => {});
    await logAction(i, 'Nuke', `<#${created.id}> (\`${created.name}\`)`, null, `Salon recréé par ${i.user.tag}`);
    return ok(i, 'Salon recréé', `Le salon a été recréé : <#${created.id}>.`);
  }
};

defs.addrole = {
  name: 'addrole',
  description: 'Ajouter un rôle à un membre',
  category: 'mod',
  perms: P.ManageRoles,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('Rôle à ajouter').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ManageRoles)) return deny(i);
    const user = i.options.getUser('membre');
    const role = i.options.getRole('role');
    const member = await requireTarget(i, user);
    if (!role || role.id === i.guild.id || role.managed || !role.editable) return fail(i, 'Rôle invalide ou au-dessus de mon rôle le plus haut.');
    if (member.roles.cache.has(role.id)) return fail(i, 'Ce membre possède déjà ce rôle.');
    const reason = reasonOf(i) || `Ajout du rôle ${role.name}`;
    await member.roles.add(role, reason);
    await logAction(i, 'Addrole', `<@${user.id}> + <@&${role.id}>`, user.id, reason);
    return ok(i, 'Rôle ajouté', `**Membre :** <@${user.id}>\n**Rôle :** <@&${role.id}>`);
  }
};

defs.removerole = {
  name: 'removerole',
  description: 'Retirer un rôle à un membre',
  category: 'mod',
  perms: P.ManageRoles,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true))
    .addRoleOption(o => o.setName('role').setDescription('Rôle à retirer').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ManageRoles)) return deny(i);
    const user = i.options.getUser('membre');
    const role = i.options.getRole('role');
    const member = await requireTarget(i, user);
    if (!role || role.id === i.guild.id || role.managed || !role.editable) return fail(i, 'Rôle invalide ou au-dessus de mon rôle le plus haut.');
    if (!member.roles.cache.has(role.id)) return fail(i, 'Ce membre ne possède pas ce rôle.');
    const reason = reasonOf(i) || `Retrait du rôle ${role.name}`;
    await member.roles.remove(role, reason);
    await logAction(i, 'Removerole', `<@${user.id}> - <@&${role.id}>`, user.id, reason);
    return ok(i, 'Rôle retiré', `**Membre :** <@${user.id}>\n**Rôle :** <@&${role.id}>`);
  }
};

defs.inrole = {
  name: 'inrole',
  description: 'Lister les membres qui possèdent un rôle',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b.addRoleOption(o => o.setName('role').setDescription('Rôle à vérifier').setRequired(true)),
  execute: i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const role = i.options.getRole('role');
    if (!role) return fail(i, 'Rôle introuvable.');
    const members = role.members;
    const lines = members.first(50).map(m => `- <@${m.id}> (\`${m.user.tag}\`)`);
    return note(i, `Membres avec ${role.name} (${members.size})`, lines.join('\n') || '*Aucun membre en cache ne possède ce rôle.*');
  }
};

defs.voicekick = {
  name: 'voicekick',
  description: 'Déconnecter un membre d\'un salon vocal',
  category: 'mod',
  perms: P.MoveMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à déconnecter').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.MoveMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    if (!member.voice?.channel) return fail(i, 'Ce membre n\'est pas dans un salon vocal.');
    const channelId = member.voice.channelId;
    const reason = reasonOf(i) || 'Voice kick';
    await member.voice.disconnect(reason);
    await logAction(i, 'Voicekick', `<@${user.id}> (\`${user.tag}\`)`, user.id, reason);
    return ok(i, 'Membre déconnecté', `<@${user.id}> a été déconnecté de <#${channelId}>.`);
  }
};

defs.voicemove = {
  name: 'voicemove',
  description: 'Déplacer un membre dans un autre salon vocal',
  category: 'mod',
  perms: P.MoveMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à déplacer').setRequired(true))
    .addChannelOption(o => o.setName('salon').setDescription('Salon vocal de destination').setRequired(true).addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.MoveMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    const ch = i.options.getChannel('salon');
    if (!member.voice?.channel) return fail(i, 'Ce membre n\'est pas dans un salon vocal.');
    if (!ch || typeof ch !== 'object' || !ch.isVoiceBased?.()) return fail(i, 'Salon vocal invalide.');
    const reason = reasonOf(i) || 'Voice move';
    await member.voice.setChannel(ch, reason);
    await logAction(i, 'Voicemove', `<@${user.id}> → <#${ch.id}>`, user.id, reason);
    return ok(i, 'Membre déplacé', `<@${user.id}> a été déplacé dans <#${ch.id}>.`);
  }
};

defs.deafen = {
  name: 'deafen',
  description: 'Rendre un membre sourd dans un salon vocal',
  category: 'mod',
  perms: P.DeafenMembers,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre à rendre sourd').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.DeafenMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    if (!member.voice?.channel) return fail(i, 'Ce membre n\'est pas dans un salon vocal.');
    const reason = reasonOf(i) || 'Deafen';
    await member.voice.setDeaf(true, reason);
    await logAction(i, 'Deafen', `<@${user.id}> (\`${user.tag}\`)`, user.id, reason);
    return ok(i, 'Membre rendu sourd', `<@${user.id}> est maintenant sourd dans <#${member.voice.channelId}>.`);
  }
};

defs.undeafen = {
  name: 'undeafen',
  description: 'Rendre l\'audio à un membre sourd',
  category: 'mod',
  perms: P.DeafenMembers,
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre à qui rendre l\'audio').setRequired(true)),
  execute: async i => {
    if (!can(i, P.DeafenMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    if (!member.voice?.channel) return fail(i, 'Ce membre n\'est pas dans un salon vocal.');
    await member.voice.setDeaf(false, `Undeafen par ${i.user.tag}`);
    await logAction(i, 'Undeafen', `<@${user.id}> (\`${user.tag}\`)`, user.id, 'Undeafen');
    return ok(i, 'Audio rétabli', `<@${user.id}> n'est plus sourd.`);
  }
};

defs.mutedlist = {
  name: 'mutedlist',
  description: 'Lister les membres actuellement mute (timeout ou rôle de mute)',
  category: 'mod',
  perms: P.ModerateMembers,
  execute: i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const muteRoleId = store.peek(i.guildId, 'muterole')?.roleId;
    const members = i.guild.members.cache.filter(m => m.isCommunicationDisabled?.() || (muteRoleId && m.roles.cache.has(muteRoleId)));
    const lines = members.first(50).map(m => {
      const until = m.communicationDisabledUntilTimestamp;
      return `- <@${m.id}> (\`${m.user.tag}\`)${until ? ` · fin <t:${Math.floor(until / 1000)}:R>` : ''}`;
    });
    return note(i, `Membres mute (${members.size})`, lines.join('\n') || '*Aucun membre mute actuellement.*');
  }
};

defs.banlist = {
  name: 'banlist',
  description: 'Afficher la liste des utilisateurs bannis du serveur',
  category: 'mod',
  perms: P.BanMembers,
  execute: async i => {
    if (!can(i, P.BanMembers)) return deny(i);
    const bans = await i.guild.bans.fetch();
    const lines = bans.first(50).map(b => `- **${b.user.tag}** (\`${b.user.id}\`)${b.reason ? ` : ${b.reason}` : ''}`);
    return note(i, `Bannis (${bans.size})`, lines.join('\n') || '*Aucun utilisateur banni.*');
  }
};

defs.nick = {
  name: 'nick',
  description: 'Changer le pseudo d\'un membre',
  category: 'mod',
  perms: P.ManageNicknames,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true))
    .addStringOption(o => o.setName('pseudo').setDescription('Nouveau pseudo').setRequired(true).setMaxLength(32))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ManageNicknames)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    const pseudo = i.options.getString('pseudo').trim();
    if (!pseudo) return fail(i, 'Pseudo invalide.');
    const reason = reasonOf(i) || 'Changement de pseudo';
    await member.setNickname(pseudo, reason);
    await logAction(i, 'Nick', `<@${user.id}> → \`${pseudo}\``, user.id, reason);
    return ok(i, 'Pseudo modifié', `**Membre :** <@${user.id}>\n**Nouveau pseudo :** ${pseudo}`);
  }
};

defs.resetnick = {
  name: 'resetnick',
  description: 'Réinitialiser le pseudo d\'un membre',
  category: 'mod',
  perms: P.ManageNicknames,
  options: b => b
    .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison').setMaxLength(500)),
  execute: async i => {
    if (!can(i, P.ManageNicknames)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    const reason = reasonOf(i) || 'Réinitialisation du pseudo';
    await member.setNickname(null, reason);
    await logAction(i, 'Resetnick', `<@${user.id}>`, user.id, reason);
    return ok(i, 'Pseudo réinitialisé', `<@${user.id}> a retrouvé son pseudo d'origine.`);
  }
};

defs.modlogs = {
  name: 'modlogs',
  description: 'Afficher l\'historique des actions de modération',
  category: 'mod',
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Filtrer sur un membre')),
  execute: i => {
    if (!can(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const entries = logs.getModLogs(i.guildId, user?.id).slice(0, 15);
    if (!entries.length) return note(i, 'Historique de modération', '*Aucune action enregistrée.*');
    return note(i, `Historique de modération${user ? ` - ${user.username}` : ''} (${entries.length})`, entries.map(e =>
      `- <t:${Math.floor(e.at / 1000)}:R> · **${e.type}**${e.moderatorId ? ` par <@${e.moderatorId}>` : ''}${e.userId ? ` → <@${e.userId}>` : ''}${e.reason ? ` : ${e.reason}` : ''}`
    ).join('\n'));
  }
};

module.exports = defs;
