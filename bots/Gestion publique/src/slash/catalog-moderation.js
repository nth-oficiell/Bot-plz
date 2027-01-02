const { ChannelType, PermissionFlagsBits } = require('discord.js');
const {
  P, store, fail, respond, payload, hasModAccess, isBotOwner, isBotBuyer, requireTarget, parseDuration, fmtDuration
} = require('../slash-core');
const logs = require('../logs');
const ensemble = require('../ensemble');

const defs = {};
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const allowed = (i, perm) => hasModAccess(i.member, i.user, i.guildId, [perm]);
const say = (i, body) => respond(i, { body, ephemeral: false });
const reasonOf = i => (i.options.getString('raison') || '').trim() || 'Aucune raison';
const NO_MENTIONS = { parse: [] };

// Le modérateur ne peut pas agir sur un membre de rang supérieur ou égal
function checkHierarchy(i, member) {
  if (isBotOwner(i.user) || isBotBuyer(i.user) || i.user.id === i.guild.ownerId) return;
  if (member.roles.highest.position >= i.member.roles.highest.position) {
    throw new Error('Ce membre a un rôle supérieur ou égal au tien.');
  }
}

const userOpt = (o, desc = 'Membre concerné') => o.setName('membre').setDescription(desc).setRequired(true);
const reasonOpt = o => o.setName('raison').setDescription('Raison').setMaxLength(400);

// ---------- Sanctions ----------
defs.ban = {
  name: 'ban',
  description: 'Bannir un membre du serveur',
  category: 'moderation',
  perms: P.BanMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre à bannir')).addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.BanMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const reason = reasonOf(i);
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (member) { await requireTarget(i, user); checkHierarchy(i, member); }
    if (member && require('../salonsroles').banProtected(member)) return fail(i, 'Ce membre a un rôle protégé contre les bans.');
    else if (user.id === i.user.id) throw new Error("Tu ne peux pas t'appliquer cette action à toi-même.");
    await require('../appel').notify(i.guild, user, reason);
    await i.guild.members.ban(user.id, { reason: `${i.user.tag} : ${reason}`, deleteMessageSeconds: require('../owner').defaultsState(i.guildId).ban });
    require('../tempbans').cancel(i.guildId, user.id);
    await say(i, `${user} a été banni du serveur`);
    await logs.record(i.guild, { type: 'ban', userId: user.id, moderatorId: i.user.id, reason });
  }
};

// Les panneaux du serveur : un réglage chacun, et +panneaux pour passer de l'un à l'autre.
defs.appel = { name: 'appel', description: 'Régler les demandes de déban', category: 'moderation', perms: P.ManageGuild,
  execute: i => require('../appel').command(i) };
defs.absences = { name: 'absences', description: 'Régler le panneau des absences du staff', category: 'moderation', perms: P.ManageGuild,
  execute: i => require('../absences').command(i) };
defs.recrutement = { name: 'recrutement', description: 'Régler le panneau de recrutement du staff', category: 'moderation', perms: P.ManageGuild,
  execute: i => require('../recrutement').command(i) };
defs.roleperso = { name: 'roleperso', description: 'Régler les rôles perso des boosters', category: 'utilitaires', perms: P.ManageGuild,
  execute: i => require('../roleperso').command(i) };
defs.panneaux = { name: 'panneaux', description: 'Demande de déban, absences, recrutement, rôles perso', category: 'utilitaires', perms: P.ManageGuild,
  execute: i => require('../panneaux').open(i) };
defs.setupall = { name: 'setupall', description: 'Tout régler d’un coup : tickets, logs, bienvenue, compteurs, panneaux…', category: 'utilitaires', perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('nom').setDescription('Le nom de ton serveur')),
  execute: i => require('../setupall').command(i, i.options.getString('nom')) };

defs.unban = {
  name: 'unban',
  description: 'Débannir un utilisateur avec son ID',
  category: 'moderation',
  perms: P.BanMembers,
  options: b => b.addStringOption(o => o.setName('id').setDescription("ID de l'utilisateur banni").setRequired(true)),
  execute: async i => {
    if (!allowed(i, P.BanMembers)) return deny(i);
    const id = i.options.getString('id').trim().replace(/[<@!>]/g, '');
    const ban = await i.guild.bans.fetch(id).catch(() => null);
    if (!ban) return fail(i, 'ID invalide : cet utilisateur n\'est pas banni.');
    await i.guild.members.unban(id, `Débanni par ${i.user.tag}`);
    require('../tempbans').cancel(i.guildId, id);
    await say(i, `<@${id}> a été débanni`);
    await logs.record(i.guild, { type: 'unban', userId: id, moderatorId: i.user.id, reason: '' });
  }
};

defs.kick = {
  name: 'kick',
  description: 'Expulser un membre du serveur',
  category: 'moderation',
  perms: P.KickMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre à expulser')).addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.KickMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const reason = reasonOf(i);
    const member = await requireTarget(i, user);
    checkHierarchy(i, member);
    await user.send(require('../kit').note(`Tu as été expulsé de **${i.guild.name}** par ${i.user} pour la raison suivante :\n\n${reason}`)).catch(() => {});
    await member.kick(`${i.user.tag} : ${reason}`);
    await say(i, `${user} a été expulsé du serveur`);
    await logs.record(i.guild, { type: 'kick', userId: user.id, moderatorId: i.user.id, reason });
  }
};

defs.tempban = {
  name: 'tempban',
  description: 'Bannir temporairement un membre (débannissement automatique à la fin)',
  category: 'moderation',
  perms: P.BanMembers,
  options: b => b
    .addUserOption(o => userOpt(o, 'Membre à bannir'))
    .addStringOption(o => o.setName('duree').setDescription('Durée (ex: 10m, 2h, 1j)').setRequired(true))
    .addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.BanMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const raw = (i.options.getString('duree') || '').trim();
    const ms = parseDuration(raw);
    if (!ms || ms < 60000) return fail(i, 'Durée invalide. Exemples : `10m`, `2h`, `1j` (minimum 1 minute).');
    if (ms > 24 * 86400000) return fail(i, "La durée maximale d'un tempban est de 24 jours.");
    const reason = reasonOf(i);
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (member) { await requireTarget(i, user); checkHierarchy(i, member); }
    if (member && require('../salonsroles').banProtected(member)) return fail(i, 'Ce membre a un rôle protégé contre les bans.');
    else if (user.id === i.user.id) throw new Error("Tu ne peux pas t'appliquer cette action à toi-même.");
    await user.send(require('../kit').note(`Tu as été banni temporairement de **${i.guild.name}** par ${i.user} pour la raison suivante :\n\n${reason}`)).catch(() => {});
    await i.guild.members.ban(user.id, { reason: `${i.user.tag} : ${reason}`, deleteMessageSeconds: require('../owner').defaultsState(i.guildId).ban });
    require('../tempbans').schedule(i.client, i.guildId, user.id, Date.now() + ms, reason);
    await say(i, `${user} a été banni temporairement pour ${fmtDuration(ms)}`);
    await logs.record(i.guild, { type: 'tempban', userId: user.id, moderatorId: i.user.id, reason: `${reason} (${fmtDuration(ms)})` });
  }
};

defs.softban = {
  name: 'softban',
  description: 'Bannir puis débannir immédiatement pour supprimer les messages',
  category: 'moderation',
  perms: P.BanMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre à softban')).addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.BanMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const reason = reasonOf(i);
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (member) { await requireTarget(i, user); checkHierarchy(i, member); }
    if (member && require('../salonsroles').banProtected(member)) return fail(i, 'Ce membre a un rôle protégé contre les bans.');
    else if (user.id === i.user.id) throw new Error("Tu ne peux pas t'appliquer cette action à toi-même.");
    await i.guild.members.ban(user.id, { deleteMessageSeconds: 7 * 86400, reason: `${i.user.tag} : ${reason}` });
    await i.guild.members.unban(user.id, `Softban : ${reason}`).catch(() => {});
    require('../tempbans').cancel(i.guildId, user.id);
    await say(i, `${user} a été softban (messages des 7 derniers jours supprimés)`);
    await logs.record(i.guild, { type: 'softban', userId: user.id, moderatorId: i.user.id, reason });
  }
};

defs.nick = {
  name: 'nick',
  description: "Changer le pseudo d'un membre",
  category: 'moderation',
  perms: P.ManageNicknames,
  options: b => b
    .addUserOption(o => userOpt(o, 'Membre concerné'))
    .addStringOption(o => o.setName('pseudo').setDescription('Nouveau pseudo').setRequired(true).setMaxLength(32))
    .addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.ManageNicknames)) return deny(i);
    const user = i.options.getUser('membre');
    const pseudo = (i.options.getString('pseudo') || '').trim();
    if (!pseudo) return fail(i, 'Utilisation : `nick <@membre> <pseudo> [raison]`');
    const member = await requireTarget(i, user);
    checkHierarchy(i, member);
    const reason = reasonOf(i);
    await member.setNickname(pseudo.slice(0, 32), `${i.user.tag} : ${reason}`);
    await say(i, `Le pseudo de ${member} est maintenant **${pseudo.slice(0, 32)}**`);
    await logs.record(i.guild, { type: 'nick', userId: user.id, moderatorId: i.user.id, reason: `Pseudo : ${pseudo.slice(0, 32)} (${reason})` });
  }
};

// ---------- Mute par rôle ----------
const MUTE_NAMES = ['muet', 'muted', 'mute'];
const muteState = guildId => store.get(guildId, 'moderation', { muteRoleId: null });
function findMuteRole(guild) {
  const id = muteState(guild.id).muteRoleId;
  return (id && guild.roles.cache.get(id)) || guild.roles.cache.find(r => MUTE_NAMES.includes(r.name.toLowerCase())) || null;
}

async function applyMuteOverwrites(guild, role) {
  const list = [...guild.channels.cache.values()].filter(ch => !ch.isThread() && ch.permissionOverwrites && ch.manageable);
  return ensemble(list, ch => ch.permissionOverwrites.edit(role, { SendMessages: false, Connect: false, AddReactions: false, Speak: false }, { reason: 'Muterole' }));
}

defs.muterole = {
  name: 'muterole',
  description: 'Créer ou mettre à jour le rôle muet du serveur',
  category: 'moderation',
  perms: P.ManageRoles,
  execute: async i => {
    if (!allowed(i, P.ManageRoles)) return deny(i);
    await i.deferReply();
    let role = findMuteRole(i.guild);
    const existed = !!role;
    if (!role) role = await i.guild.roles.create({ name: 'muet', permissions: [], reason: `Muterole par ${i.user.tag}` });
    const state = muteState(i.guildId);
    state.muteRoleId = role.id;
    store.save();
    const n = await applyMuteOverwrites(i.guild, role);
    return respond(i, { body: `${existed ? 'Rôle muet existant mis à jour' : 'Rôle muet créé'} : ${role}\nPermissions appliquées sur **${n}** salons.`, ephemeral: false });
  }
};

defs.mute = {
  name: 'mute',
  description: 'Rendre muet un membre (rôle muet)',
  category: 'moderation',
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre à rendre muet')).addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.ModerateMembers)) return deny(i);
    const role = findMuteRole(i.guild);
    if (!role) return fail(i, `Ce serveur ne possède pas de rôle muet. Utilise \`${require('../owner').guildPrefix(i.guildId)}muterole\`.`);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    checkHierarchy(i, member);
    if (member.roles.cache.has(role.id)) return fail(i, 'Ce membre est déjà muet.');
    const reason = reasonOf(i);
    await member.roles.add(role, `${i.user.tag} : ${reason}`);
    await say(i, `${user} a été mute`);
    await logs.record(i.guild, { type: 'mute', userId: user.id, moderatorId: i.user.id, reason });
  }
};

defs.unmute = {
  name: 'unmute',
  description: 'Retirer le mute (rôle muet) d\'un membre',
  category: 'moderation',
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre à rendre la parole')),
  execute: async i => {
    if (!allowed(i, P.ModerateMembers)) return deny(i);
    const role = findMuteRole(i.guild);
    if (!role) return fail(i, 'Ce serveur ne possède pas de rôle muet.');
    const user = i.options.getUser('membre');
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    if (!member) return fail(i, "Ce membre n'est pas sur le serveur.");
    if (!member.roles.cache.has(role.id)) return fail(i, "Ce membre n'est pas muet.");
    await member.roles.remove(role, `Unmute par ${i.user.tag}`);
    await say(i, `${user} a été unmute`);
    await logs.record(i.guild, { type: 'unmute', userId: user.id, moderatorId: i.user.id, reason: '' });
  }
};

// ---------- Salons ----------
const channelOpt = o => o.setName('salon').setDescription('Salon concerné (par défaut : le salon actuel)')
  .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum, ChannelType.GuildStageVoice);
const allOpt = o => o.setName('cible').setDescription('Tous les salons du serveur').addChoices({ name: 'Tous les salons', value: 'all' });

function channelsOf(i) {
  return [...i.guild.channels.cache.values()].filter(c => c.permissionOverwrites && !c.isThread() && c.manageable);
}

const setAll = (i, channels, perms, reason) => ensemble(channels, ch => ch.permissionOverwrites.edit(i.guild.id, perms, { reason }));

function lockCommand(name, lock) {
  defs[name] = {
    name,
    description: lock ? 'Verrouiller un salon (ou tous avec « all »)' : 'Déverrouiller un salon (ou tous avec « all »)',
    category: 'moderation',
    perms: P.ManageChannels,
    options: b => b.addStringOption(allOpt).addChannelOption(channelOpt),
    execute: async i => {
      if (!allowed(i, P.ManageChannels)) return deny(i);
      const perms = { SendMessages: lock ? false : null };
      const verb = lock ? 'fermés' : 'rouverts';
      if (i.options.getString('cible') === 'all') {
        await i.deferReply();
        const list = channelsOf(i);
        const n = await setAll(i, list, perms, `Tous les salons ${verb} par ${i.user.tag}`);
        if (!n) return fail(i, 'Aucun salon n’a pu être changé : donne-moi la permission « Gérer les rôles » (et « Gérer les salons »).');
        const missed = i.guild.channels.cache.filter(c => c.permissionOverwrites && !c.isThread()).size - n;
        await respond(i, { body: `**${n}** salon${n > 1 ? 's' : ''} ${n > 1 ? verb : verb.slice(0, -1)}${missed > 0 ? `\n-# ${missed} pas changé${missed > 1 ? 's' : ''} : il me manque la permission dessus.` : ''}`, ephemeral: false });
        await logs.sendLog(i.guild, 'Alerte', `${i.user} vient de ${lock ? 'fermer' : 'rouvrir'} tous les salons du serveur.`, null, 'alerteperm');
        return;
      }
      const channel = i.options.getChannel('salon') || i.channel;
      await channel.permissionOverwrites.edit(i.guild.id, perms, { reason: `Salon ${lock ? 'fermé' : 'rouvert'} par ${i.user.tag}` });
      await say(i, lock ? `Les membres ne peuvent plus parler dans <#${channel.id}>` : `Les membres peuvent à nouveau parler dans <#${channel.id}>`);
      await logs.record(i.guild, { type: name, userId: null, moderatorId: i.user.id, body: `${i.user} a \`${lock ? 'verrouillé' : 'déverrouillé'}\` le salon <#${channel.id}>` });
    }
  };
}
lockCommand('lock', true);
lockCommand('unlock', false);

function hideCommand(name, hide) {
  defs[name] = {
    name,
    description: hide ? 'Cacher un salon aux membres' : 'Rendre un salon à nouveau visible',
    category: 'moderation',
    perms: P.ManageChannels,
    options: b => b.addChannelOption(channelOpt),
    execute: async i => {
      if (!allowed(i, P.ManageChannels)) return deny(i);
      const channel = i.options.getChannel('salon') || i.channel;
      await channel.permissionOverwrites.edit(i.guild.id, { ViewChannel: hide ? false : null }, { reason: `Salon ${hide ? 'caché' : 'visible'} par ${i.user.tag}` });
      await say(i, hide ? `Les membres ne peuvent plus voir le salon <#${channel.id}>` : `Les membres peuvent à nouveau voir le salon <#${channel.id}>`);
      await logs.record(i.guild, { type: name, userId: null, moderatorId: i.user.id, body: `${i.user} a utilisé la commande \`${name}\` sur le salon <#${channel.id}>` });
    }
  };
}
hideCommand('hide', true);
hideCommand('unhide', false);

defs.renew = {
  name: 'renew',
  description: 'Recréer le salon actuel (supprime tous les messages)',
  category: 'moderation',
  perms: P.ManageChannels,
  execute: async i => {
    if (!allowed(i, P.ManageChannels)) return deny(i);
    const old = i.channel;
    if (require('../salonsroles').renewProtected(old)) return fail(i, 'Ce salon est protégé contre le renew.');
    if (!old.deletable || !old.clone) return fail(i, 'Impossible de renew ce salon.');
    const fresh = await old.clone({ reason: `Renew par ${i.user.tag}` });
    await fresh.setParent(old.parentId, { lockPermissions: false }).catch(() => {});
    await fresh.setPosition(old.position).catch(() => {});
    await old.delete(`Renew par ${i.user.tag}`);
    await fresh.send({ ...payload({ body: `<@${i.user.id}> Salon recréé !` }), allowedMentions: { users: [i.user.id] } }).catch(() => {});
    await logs.record(i.guild, { type: 'renew', userId: null, moderatorId: i.user.id, body: `${i.user} a \`renew\` le salon ${old.name}` });
  }
};

defs.slowmode = {
  name: 'slowmode',
  description: 'Mettre un mode lent sur un salon (ex: 10s, 5m, off)',
  category: 'moderation',
  perms: P.ManageChannels,
  options: b => b
    .addStringOption(o => o.setName('duree').setDescription('Durée (10s, 5m, 1h) ou off').setRequired(true))
    .addChannelOption(o => o.setName('salon').setDescription('Salon concerné').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
  execute: async i => {
    if (!allowed(i, P.ManageChannels)) return deny(i);
    const raw = i.options.getString('duree').trim().toLowerCase();
    const channel = i.options.getChannel('salon') || i.channel;
    if (!channel.setRateLimitPerUser) return fail(i, 'Ce salon ne supporte pas le mode lent.');
    if (raw === 'off' || raw === '0') {
      await channel.setRateLimitPerUser(0, `Slowmode par ${i.user.tag}`);
      await say(i, `Le mode lent est maintenant désactivé dans <#${channel.id}>`);
      return logs.record(i.guild, { type: 'slowmode', userId: null, moderatorId: i.user.id, body: `${i.user} a désactivé le \`slowmode\` sur le salon <#${channel.id}>` });
    }
    const ms = parseDuration(raw);
    if (!ms) return fail(i, `Aucune durée valide trouvée pour \`${raw}\` (exemples : 10s, 5m, 1h).`);
    const seconds = Math.round(ms / 1000);
    if (seconds > 21600) return fail(i, 'Le mode lent ne peut pas être supérieur à 6h.');
    if (channel.rateLimitPerUser === seconds) return fail(i, `Le mode lent est déjà défini sur ${raw} dans <#${channel.id}>.`);
    await channel.setRateLimitPerUser(seconds, `Slowmode par ${i.user.tag}`);
    await say(i, `Le mode lent est maintenant de ${raw} dans <#${channel.id}>`);
    await logs.record(i.guild, { type: 'slowmode', userId: null, moderatorId: i.user.id, body: `${i.user} a mis un \`slowmode\` de ${raw} sur le salon <#${channel.id}>` });
  }
};

defs.clear = {
  name: 'clear',
  description: 'Supprimer des messages (1 à 100), éventuellement ceux d\'un membre',
  category: 'moderation',
  perms: P.ManageMessages,
  options: b => b
    .addIntegerOption(o => o.setName('nombre').setDescription('Nombre de messages (1 à 100, défaut : 100)').setMinValue(1).setMaxValue(100))
    .addUserOption(o => o.setName('membre').setDescription('Ne supprimer que les messages de ce membre')),
  execute: async i => {
    if (!allowed(i, P.ManageMessages)) return deny(i);
    const amount = Math.min(i.options.getInteger('nombre') || require('../owner').defaultsState(i.guildId).clear, 100);
    const target = i.options.getUser('membre');
    const channel = i.channel;
    // En commande à préfixe, le message de commande est supprimé avec les autres
    const invoking = channel.messages.cache.get(i.id);
    if (invoking) await invoking.delete().catch(() => {});
    let deleted;
    if (target) {
      const fetched = await channel.messages.fetch({ limit: 100 });
      const mine = [...fetched.filter(m => m.author.id === target.id).values()].slice(0, amount);
      deleted = (await channel.bulkDelete(mine, true)).size;
    } else {
      deleted = (await channel.bulkDelete(amount, true)).size;
    }
    const done = await channel.send({ ...payload({ body: `${deleted} message(s) supprimé(s)${target ? ` de ${target.tag}` : ''}` }), allowedMentions: NO_MENTIONS });
    setTimeout(() => done.delete().catch(() => {}), 4000);
    await logs.record(i.guild, { type: 'clear', userId: target?.id || null, moderatorId: i.user.id, body: `${i.user} a \`clear\` ${deleted} message(s) dans <#${channel.id}>${target ? ` de ${target}` : ''}` });
  }
};

defs.purgeuser = {
  name: 'purgeuser',
  description: "Supprimer les messages d'un membre dans le salon",
  category: 'moderation',
  perms: P.ManageMessages,
  options: b => b
    .addUserOption(o => userOpt(o, 'Membre concerné'))
    .addIntegerOption(o => o.setName('nombre').setDescription('Nombre de messages à supprimer (1 à 100, défaut : 50)').setMinValue(1).setMaxValue(100)),
  execute: async i => {
    if (!allowed(i, P.ManageMessages)) return deny(i);
    const user = i.options.getUser('membre');
    const channel = i.channel;
    if (typeof channel.bulkDelete !== 'function') return fail(i, 'Cette commande ne fonctionne que dans un salon textuel.');
    const amount = Math.min(Math.max(i.options.getInteger('nombre') || 50, 1), 100);
    const invoking = channel.messages.cache.get(i.id);
    if (invoking) await invoking.delete().catch(() => {});
    const fetched = await channel.messages.fetch({ limit: 100 });
    const mine = [...fetched.filter(m => m.author?.id === user.id).values()].slice(0, amount);
    if (!mine.length) return fail(i, `Aucun message de ${user} à supprimer dans ce salon.`);
    const deleted = await channel.bulkDelete(mine, true).catch((e) => { fail(i, `Suppression impossible : ${e.message}`); return null; });
    if (!deleted) return;
    const done = await channel.send({ ...payload({ body: `${deleted.size} message(s) supprimé(s) de ${user.tag}` }), allowedMentions: NO_MENTIONS });
    setTimeout(() => done.delete().catch(() => {}), 4000);
    await logs.record(i.guild, { type: 'purgeuser', userId: user.id, moderatorId: i.user.id, body: `${i.user} a \`purgeuser\` ${deleted.size} message(s) de ${user} dans <#${channel.id}>` });
  }
};

defs.snipe = {
  name: 'snipe',
  description: 'Afficher les derniers messages supprimés du salon',
  category: 'moderation',
  perms: P.ManageMessages,
  options: b => b.addIntegerOption(o => o.setName('nombre').setDescription('Nombre de messages (1 à 10, défaut : 5)').setMinValue(1).setMaxValue(10)),
  execute: async i => {
    if (!allowed(i, P.ManageMessages)) return deny(i);
    const count = Math.min(Math.max(i.options.getInteger('nombre') || 5, 1), 10);
    const list = require('../snipe').getDeleted(i.channelId).slice(0, count);
    if (!list.length) return respond(i, { body: '*Aucun message supprimé récemment dans ce salon.*', ephemeral: false });
    const body = list.map(m => `**${m.authorTag}** <t:${Math.floor(m.at / 1000)}:R>\n${m.content ? String(m.content).slice(0, 500) : '*Aucun texte*'}${m.attachments?.length ? `\n**Pièces jointes :** ${m.attachments.length}` : ''}`).join('\n\n').slice(0, 3900);
    return respond(i, { body, ephemeral: false });
  }
};

// ---------- Rôles et emojis ----------
defs.massiverole = {
  name: 'massiverole',
  description: 'Ajouter ou retirer un rôle à tous les membres du serveur',
  category: 'moderation',
  perms: P.Administrator,
  options: b => b
    .addSubcommand(sc => sc.setName('add').setDescription('Ajouter un rôle à tous les membres')
      .addRoleOption(o => o.setName('role').setDescription('Rôle à ajouter').setRequired(true)))
    .addSubcommand(sc => sc.setName('remove').setDescription('Retirer un rôle à tous les membres')
      .addRoleOption(o => o.setName('role').setDescription('Rôle à retirer').setRequired(true))),
  execute: async (i, client, sub) => {
    if (!(isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || i.member?.permissions?.has(P.Administrator))) return deny(i);
    const action = sub || i.options.getSubcommand();
    const role = i.options.getRole('role');
    if (!role) return fail(i, 'Donne un rôle.');
    if (role.managed || role.id === i.guild.id) return fail(i, 'Ce rôle ne peut pas être attribué.');
    if (!role.editable) return fail(i, `Mon rôle n'est pas assez haut pour gérer le rôle **${role.name}**.`);
    if (!isBotOwner(i.user) && !isBotBuyer(i.user) && i.user.id !== i.guild.ownerId && i.member.roles.highest.position <= role.position) {
      return fail(i, `Ton rôle doit être supérieur à **${role.name}**.`);
    }
    await say(i, action === 'add'
      ? `**${role.name}** est en train d'être ajouté à tous les membres du serveur`
      : `**${role.name}** est en train d'être retiré à tous les membres du serveur`);
    const members = await i.guild.members.fetch();
    (async () => {
      for (const m of members.values()) {
        if (action === 'add' && !m.roles.cache.has(role.id)) await m.roles.add(role, `Massiverole par ${i.user.tag}`).catch(() => {});
        if (action === 'remove' && m.roles.cache.has(role.id)) await m.roles.remove(role, `Massiverole par ${i.user.tag}`).catch(() => {});
      }
      await logs.record(i.guild, { type: 'massiverole', userId: null, moderatorId: i.user.id, body: `${i.user} a terminé \`massiverole ${action}\` pour le rôle **${role.name}**` });
    })();
  }
};

defs.emoji = {
  name: 'emoji',
  description: 'Ajouter des émojis personnalisés copiés depuis un autre serveur',
  category: 'moderation',
  perms: P.ManageGuildExpressions,
  options: b => b.addStringOption(o => o.setName('emojis').setDescription('Un ou plusieurs émojis personnalisés').setRequired(true)),
  greedy: 'emojis',
  execute: async i => {
    if (!allowed(i, P.ManageGuildExpressions)) return deny(i);
    const found = [...i.options.getString('emojis').matchAll(/<(a?):(\w{2,32}):(\d{17,20})>/g)];
    if (!found.length) return fail(i, 'Donne au moins un émoji du serveur.');
    let added = 0;
    for (const [, animated, name, id] of found) {
      const url = `https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'png'}`;
      await i.guild.emojis.create({ attachment: url, name, reason: `Emoji ajouté par ${i.user.tag}` }).then(() => added++).catch(() => {});
    }
    if (!added) return fail(i, "Impossible d'ajouter ces émojis (serveur plein ou permission manquante).");
    return say(i, `${added} émoji(s) ajouté(s)`);
  }
};

// ---------- Avertissements ----------
const warnState = guildId => {
  const state = store.get(guildId, 'warns', { nextId: 0, users: {} });
  state.nextId = Number(state.nextId) || 0;
  state.users ??= {};
  return state;
};

defs.warn = {
  name: 'warn',
  description: 'Avertir un membre',
  category: 'moderation',
  prefixOnly: true,
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre à avertir')).addStringOption(reasonOpt),
  execute: async i => {
    if (!allowed(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const member = await requireTarget(i, user);
    checkHierarchy(i, member);
    const reason = reasonOf(i);
    const state = warnState(i.guildId);
    const list = (state.users[user.id] ??= []);
    const id = ++state.nextId;
    list.push({ id, reason, moderatorId: i.user.id, at: Date.now() });
    store.save();
    await user.send(require('../kit').note(`Tu as reçu un avertissement sur **${i.guild.name}** par ${i.user} pour la raison suivante :\n\n${reason}`)).catch(() => {});
    const auto = await require('../warnsanctions').apply(i.guild, member, list.length, reason);
    await say(i, `${user} a été averti (avertissement n°${id}) : ${reason}${auto ? `\n**Sanction automatique (${list.length} avertissements) :** ${auto}` : ''}`);
    await logs.record(i.guild, { type: 'warn', userId: user.id, moderatorId: i.user.id, reason });
    if (auto) await logs.record(i.guild, { type: 'autosanction', userId: user.id, moderatorId: i.user.id, reason: `${auto} après ${list.length} avertissements` });
  }
};

defs.warnings = {
  name: 'warnings',
  description: "Afficher les avertissements d'un membre",
  category: 'moderation',
  prefixOnly: true,
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre concerné')),
  execute: async i => {
    if (!allowed(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const state = warnState(i.guildId);
    const list = state.users[user.id] || [];
    if (!list.length) return say(i, `${user} n'a aucun avertissement.`);
    return say(i, `**Avertissements de ${user} (${list.length})**\n${list.map(w => `**#${w.id}** <t:${Math.floor(w.at / 1000)}:d> par <@${w.moderatorId}> : ${w.reason}`).join('\n')}`);
  }
};

defs.unwarn = {
  name: 'unwarn',
  description: 'Retirer un avertissement à un membre',
  category: 'moderation',
  prefixOnly: true,
  perms: P.ModerateMembers,
  options: b => b
    .addUserOption(o => userOpt(o, 'Membre concerné'))
    .addIntegerOption(o => o.setName('numero').setDescription("Numéro de l'avertissement").setRequired(true).setMinValue(1)),
  execute: async i => {
    if (!allowed(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const numero = i.options.getInteger('numero');
    const state = warnState(i.guildId);
    const list = state.users[user.id] || [];
    const idx = list.findIndex(w => w.id === numero);
    if (idx === -1) return fail(i, `Aucun avertissement n°${numero} pour ce membre.`);
    list.splice(idx, 1);
    if (!list.length) delete state.users[user.id];
    store.save();
    await say(i, `Avertissement n°${numero} retiré à ${user}`);
    await logs.record(i.guild, { type: 'unwarn', userId: user.id, moderatorId: i.user.id, reason: `Avertissement n°${numero} retiré` });
  }
};

defs.clearwarnings = {
  name: 'clearwarnings',
  description: "Supprimer tous les avertissements d'un membre",
  category: 'moderation',
  prefixOnly: true,
  perms: P.ModerateMembers,
  options: b => b.addUserOption(o => userOpt(o, 'Membre concerné')),
  execute: async i => {
    if (!allowed(i, P.ModerateMembers)) return deny(i);
    const user = i.options.getUser('membre');
    const state = warnState(i.guildId);
    const list = state.users[user.id] || [];
    if (!list.length) return fail(i, `${user} n'a aucun avertissement.`);
    const count = list.length;
    delete state.users[user.id];
    store.save();
    await say(i, `${count} avertissement(s) supprimé(s) à ${user}`);
    await logs.record(i.guild, { type: 'clearwarnings', userId: user.id, moderatorId: i.user.id, reason: `${count} avertissement(s) supprimé(s)` });
  }
};

module.exports = defs;
