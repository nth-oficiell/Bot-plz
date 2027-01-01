// Commandes « Salons et rôles » reprises de Gestion classic, adaptées à Gestion V4 :
// permissions Discord par serveur, configuration par serveur, aucun contournement owner/buyer.
const { ChannelType, PermissionFlagsBits: P } = require('discord.js');
const {
  store, resolveRole, resolveChannel, parseId, parseDuration, fmtDuration, UserError
} = require('../core');
const sr = require('../salonsroles');
const ensemble = require('../ensemble');

const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

// ---------- Arguments ----------
const channelFrom = (guild, token) => {
  if (!token) return null;
  const id = parseId(token);
  if (id) return guild.channels.cache.get(id) || null;
  if (/^#/.test(token)) return resolveChannel(guild, token);
  return null;
};
async function memberFrom(guild, token) {
  const id = parseId(token);
  if (!id) return null;
  return guild.members.cache.get(id) || await guild.members.fetch(id).catch(() => null);
}

// [@membre/rôle] [#salon] dans n'importe quel ordre ; par défaut @everyone et le salon actuel.
// Un nom de rôle avec des espaces (« VIP Gold ») est reconnu en prenant tous les mots restants.
const EVERYONE = ['@everyone', 'everyone', 'tous', 'toutlemonde'];
async function targetAndChannel(ctx, { channel = true } = {}) {
  const guild = ctx.guild;
  let target = null;
  let chan = null;
  const tokens = [...ctx.args];
  while (tokens.length) {
    const t = tokens[0];
    const c = channel && !chan ? channelFrom(guild, t) : null;
    if (c) { chan = c; tokens.shift(); continue; }
    if (!target) {
      if (EVERYONE.includes(String(t).toLowerCase())) { target = guild.roles.everyone; tokens.shift(); continue; }
      const m = await memberFrom(guild, t);
      if (m) { target = m; tokens.shift(); continue; }
      const r = resolveRole(guild, t);
      if (r) {
        // Nom complet avec des espaces (« VIP Gold ») : on prend tout ce qui reste
        const full = tokens.length > 1 ? resolveRole(guild, tokens.join(' ')) : null;
        if (full && full.id === r.id) { target = full; tokens.length = 0; continue; }
        target = r; tokens.shift(); continue;
      }
      if (tokens.length > 1) {
        const multi = resolveRole(guild, tokens.join(' '));
        if (multi) { target = multi; tokens.length = 0; continue; }
      }
    }
    throw new UserError(`Argument non reconnu : \`${String(t).slice(0, 50)}\``);
  }
  return { target: target || guild.roles.everyone, channel: chan || ctx.channel };
}
const show = (target) => (target.id === target.guild.id ? '@everyone' : `${target}`);

// ---------- Permissions de salons ----------
const manageable = (guild) => [...guild.channels.cache.values()].filter((c) => !c.isThread() && c.permissionOverwrites && c.manageable);

async function setPerms(channel, target, perms, author) {
  const ch = channel.isThread() ? channel.parent : channel;
  if (!ch?.permissionOverwrites) throw new UserError('Ce salon ne permet pas de modifier les permissions.');
  await ch.permissionOverwrites.edit(target, perms, { reason: `Commande de ${author.tag}` });
}

// Discord exige « Gérer les rôles » pour modifier les permissions d'un salon (même pour @everyone).
function checkOverwrites(ctx) {
  const me = ctx.guild.members?.me;
  if (!me) return;
  const perms = typeof me.permissionsIn === 'function' ? me.permissionsIn(ctx.channel) : me.permissions;
  if (perms && !perms.has(P.ManageRoles) && !perms.has(P.Administrator)) {
    throw new UserError("Il me faut la permission « Gérer les rôles » pour changer les permissions des salons.");
  }
}

async function setEverywhere(ctx, perms, done) {
  const { target } = await targetAndChannel(ctx, { channel: false });
  checkOverwrites(ctx);
  await ctx.channel.sendTyping().catch(() => {});
  const list = manageable(ctx.guild);
  if (!list.length) throw new UserError("Aucun salon ne peut être modifié : il me faut « Gérer les salons ».");
  let why = null;
  const n = await ensemble(list, async (ch) => {
    try { await ch.permissionOverwrites.edit(target, perms, { reason: `Commande de ${ctx.author.tag}` }); }
    catch (e) { if (!why) why = e; throw e; }
  });
  if (!n) throw new UserError(`Aucun salon n’a pu être changé${why ? ` : ${why.message || why}` : ''}. Vérifie que j’ai « Gérer les rôles » et « Gérer les salons ».`);
  return ctx.ok(done, `**Cible :** ${show(target)}\n**Résultat :** ${n}/${list.length} salon(s).`);
}

async function setOne(ctx, perms, done) {
  const { target, channel } = await targetAndChannel(ctx);
  await setPerms(channel, target, perms, ctx.author);
  return ctx.ok(done, `**Cible :** ${show(target)}\n**Salon :** <#${channel.isThread() ? channel.parentId : channel.id}>`);
}

// ---------- Listes add / remove / clear / list ----------
async function listCommand(ctx, { key, parse, fmt, title, usage, source = (id) => sr.conf(id), max = 0 }) {
  const c = source(ctx.guild.id);
  const list = Array.isArray(c[key]) ? c[key] : [];
  c[key] = list;
  const action = String(ctx.args[0] || 'list').toLowerCase();
  if (action === 'list' || action === 'liste') return ctx.note(title, list.map(fmt).join('\n') || '*Aucun*');
  if (action === 'clear' || action === 'vider') {
    c[key] = [];
    store.save();
    return ctx.ok(title, 'Liste vidée.');
  }
  const add = action === 'add' || action === 'ajouter';
  const remove = action === 'remove' || action === 'retirer';
  if (!add && !remove) throw new UserError(`Utilisation : \`${usage}\``);
  const id = parse(ctx.args[1]);
  if (!id) throw new UserError(`Utilisation : \`${usage}\``);
  const was = list.includes(id);
  if (add && !was && max && list.length >= max) throw new UserError(`Limite de ${max} rôles atteinte.`);
  c[key] = list.filter((x) => x !== id);
  if (add) c[key].push(id);
  store.save();
  return ctx.ok(title, `${fmt(id)} ${add ? 'ajouté' : 'retiré'}.`);
}

function roleListCommand({ name, description, key, title, needManage = false, source, max = 0 }) {
  return {
    name, description, category: 'salons', perms: [P.Administrator], usage: '<add|remove|clear|list> <@role>',
    execute: (ctx) => {
      if (!ctx.can([P.Administrator])) return deny(ctx);
      return listCommand(ctx, {
        key, title, source, max,
        usage: `${ctx.prefix}${name} <add/remove/clear/list> <@role>`,
        parse: (t) => {
          const role = resolveRole(ctx.guild, t);
          if (!role) return ['remove', 'retirer'].includes(String(ctx.args[0] || '').toLowerCase()) ? parseId(t) : null;
          if (needManage) sr.checkAutoRole(ctx, role);
          else if (!sr.elevated(ctx) && (ctx.member?.roles?.highest?.position ?? 0) <= role.position) {
            throw new UserError(`Ton rôle doit être supérieur à **${role.name}**.`);
          }
          return role.id;
        },
        fmt: (id) => `<@&${id}>`
      });
    }
  };
}

function channelListCommand({ name, description, key, title }) {
  return {
    name, description, category: 'salons', perms: [P.ManageChannels], usage: '<add|remove|clear|list> [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return listCommand(ctx, {
        key, title,
        usage: `${ctx.prefix}${name} <add/remove/clear/list> [#salon]`,
        parse: (t) => (t ? (channelFrom(ctx.guild, t)?.id || (['remove', 'retirer'].includes(String(ctx.args[0] || '').toLowerCase()) ? parseId(t) : null)) : ctx.channel.id),
        fmt: (id) => `<#${id}>`
      });
    }
  };
}

async function memberAndRole(ctx, args) {
  const member = sr.checkMember(ctx, await memberFrom(ctx.guild, args[0]));
  const role = sr.checkRole(ctx, resolveRole(ctx.guild, args.slice(1).join(' ')));
  return { member, role };
}

const autoroleConf = (guildId) => {
  const c = store.get(guildId, 'autorole', { roles: [] });
  c.roles = Array.isArray(c.roles) ? c.roles : [];
  return c;
};

module.exports = [
  // ===== Salons =====
  {
    name: 'hideall', description: 'Cacher tous les salons du serveur pour un rôle ou un membre', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setEverywhere(ctx, { ViewChannel: false }, 'Salons cachés');
    }
  },
  {
    name: 'unhideall', description: 'Rendre tous les salons du serveur visibles pour un rôle ou un membre', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setEverywhere(ctx, { ViewChannel: null }, 'Salons affichés');
    }
  },
  {
    name: 'lockreact', description: 'Bloquer les réactions dans un salon', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre] [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setOne(ctx, { AddReactions: false }, 'Réactions bloquées');
    }
  },
  {
    name: 'unlockreact', description: 'Autoriser de nouveau les réactions dans un salon', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre] [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setOne(ctx, { AddReactions: null }, 'Réactions débloquées');
    }
  },
  {
    name: 'permpic', description: 'Autoriser l\'envoi de photos et de liens dans un salon', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre] [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setOne(ctx, { AttachFiles: true, EmbedLinks: true }, 'Envoi de photos autorisé');
    }
  },
  {
    name: 'unpermpic', description: 'Retirer l\'envoi de photos et de liens dans un salon', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre] [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setOne(ctx, { AttachFiles: null, EmbedLinks: null }, "Permission d'envoyer des photos retirée");
    }
  },
  {
    name: 'permpicall', description: 'Autoriser l\'envoi de photos et de liens dans tous les salons', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setEverywhere(ctx, { AttachFiles: true, EmbedLinks: true }, 'Envoi de photos autorisé');
    }
  },
  {
    name: 'unpermpicall', description: 'Refuser l\'envoi de photos et de liens dans tous les salons', category: 'salons', perms: [P.ManageChannels], usage: '[@everyone|@rôle|@membre]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      return setEverywhere(ctx, { AttachFiles: false, EmbedLinks: false }, 'Envoi de photos refusé');
    }
  },
  {
    name: 'modchannel', description: 'Limiter les commandes de modération à un salon', category: 'salons', perms: [P.ManageGuild], usage: '<on|off> [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageGuild])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      const action = String(ctx.args[0] || '').toLowerCase();
      if (action === 'off' || action === 'non') {
        c.modchannel = null;
        store.save();
        return ctx.ok('Salon de modération', 'Salon de modération exclusif désactivé.');
      }
      if (action !== 'on' && action !== 'oui') throw new UserError(`Utilisation : \`${ctx.prefix}modchannel <on/off> [#salon]\``);
      const ch = ctx.args[1] ? channelFrom(ctx.guild, ctx.args[1]) : ctx.channel;
      if (!ch) throw new UserError('Salon introuvable.');
      c.modchannel = ch.id;
      store.save();
      return ctx.ok('Salon de modération', `Les commandes de modération ne fonctionnent plus que dans <#${ch.id}>.`);
    }
  },
  channelListCommand({ name: 'norenew', description: 'Protéger des salons contre le renew', key: 'norenew', title: 'Salons protégés contre le renew' }),
  channelListCommand({ name: 'piconly', description: 'Rendre des salons à selfie (photos uniquement)', key: 'piconly', title: 'Salons à selfie (photos uniquement)' }),
  {
    name: 'sync', description: 'Synchroniser les permissions des salons sur leur catégorie', category: 'salons', perms: [P.ManageChannels], usage: '[channel|category|all|muterole] [salon]',
    execute: async (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const { guild } = ctx;
      const what = String(ctx.args[0] || 'channel').toLowerCase();
      const raw = ctx.args[1];
      const reason = `Sync par ${ctx.author.tag}`;
      if (what === 'muterole') {
        const id = store.peek(guild.id, 'muterole')?.roleId;
        const role = (id && guild.roles.cache.get(id)) || guild.roles.cache.find((r) => ['muet', 'muted', 'mute'].includes(r.name.toLowerCase()));
        if (!role) throw new UserError('Aucun rôle muet sur ce serveur.');
        const n = await ensemble(manageable(guild), (ch) => ch.permissionOverwrites.edit(role, { SendMessages: false, Connect: false, AddReactions: false, Speak: false }, { reason }));
        return ctx.ok('Rôle muet synchronisé', `Permissions du rôle muet appliquées sur **${n}** salon(s).`);
      }
      let targets;
      const given = raw ? channelFrom(guild, raw) || guild.channels.cache.get(raw) : null;
      if (raw && !given) throw new UserError('Salon ou catégorie introuvable.');
      if (what === 'all') targets = manageable(guild).filter((c) => c.parent);
      else if (what === 'category') {
        const ref = given || ctx.channel;
        const category = ref.type === ChannelType.GuildCategory ? ref : (ref.isThread() ? ref.parent?.parent : ref.parent);
        if (!category) throw new UserError('Aucune catégorie trouvée.');
        targets = manageable(guild).filter((c) => c.parentId === category.id);
      } else {
        const ch = what === 'channel' ? given || ctx.channel : channelFrom(guild, what);
        if (!ch) throw new UserError(`Utilisation : \`${ctx.prefix}sync [channel/category/all/muterole] [#salon]\``);
        if (!ch.parent || ch.isThread() || !ch.manageable) throw new UserError('Ce salon ne peut pas être synchronisé (pas de catégorie ou permission manquante).');
        targets = [ch];
      }
      const n = await ensemble(targets, (ch) => ch.lockPermissions());
      return ctx.ok('Synchronisation', `**${n}/${targets.length}** salon(s) synchronisé(s).`);
    }
  },
  {
    name: 'autothread', description: 'Créer automatiquement un thread pour chaque message d\'un salon', category: 'salons', perms: [P.ManageChannels], usage: '<add|remove|list|clear> [#salon]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      const action = String(ctx.args[0] || 'list').toLowerCase();
      if (action === 'list' || action === 'liste') {
        return ctx.note('Salons autothread', Object.keys(c.autothread).map((id) => `<#${id}>`).join('\n') || '*Aucun*');
      }
      if (action === 'clear' || action === 'vider') {
        c.autothread = {};
        store.save();
        return ctx.ok('Autothread', 'Autothread désactivé partout.');
      }
      const channel = ctx.args[1] ? channelFrom(ctx.guild, ctx.args[1]) : ctx.channel;
      const id = channel?.id || parseId(ctx.args[1]);
      const add = action === 'add' || action === 'ajouter';
      const remove = action === 'remove' || action === 'retirer';
      if (add) {
        if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) throw new UserError('Choisis un salon textuel.');
        c.autothread[id] ??= { message: '' };
      } else if (remove && id) {
        delete c.autothread[id];
      } else {
        throw new UserError(`Utilisation : \`${ctx.prefix}autothread <add/remove/list/clear> [#salon]\``);
      }
      store.save();
      return ctx.ok('Autothread', `Autothread ${add ? 'activé' : 'désactivé'} dans <#${id}>.`);
    }
  },
  {
    name: 'threadmessage', description: 'Définir le message envoyé dans les threads automatiques d\'un salon', category: 'salons', perms: [P.ManageChannels], usage: '<#salon> <set|clear> [message]',
    execute: (ctx) => {
      if (!ctx.can([P.ManageChannels])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      const channel = channelFrom(ctx.guild, ctx.args[0]);
      const action = String(ctx.args[1] || '').toLowerCase();
      if (!channel || !['set', 'clear'].includes(action)) throw new UserError(`Utilisation : \`${ctx.prefix}threadmessage <#salon> <set|clear> [message]\``);
      if (!c.autothread[channel.id]) throw new UserError(`Ce salon n'est pas un salon autothread (voir \`${ctx.prefix}autothread add\`).`);
      const value = action === 'set' ? ctx.args.slice(2).join(' ').slice(0, 1900) : '';
      if (action === 'set' && !value) throw new UserError('Écris le message à envoyer.');
      c.autothread[channel.id].message = value;
      store.save();
      return ctx.ok('Message des threads', `Message des threads de <#${channel.id}> ${action === 'set' ? 'enregistré' : 'supprimé'}.`);
    }
  },

  // ===== Rôles =====
  roleListCommand({ name: 'antiaddrole', description: 'Rôles impossibles à ajouter aux membres', key: 'antiaddrole', title: 'Rôles impossibles à ajouter' }),
  roleListCommand({ name: 'antibanrole', description: 'Rôles protégés contre les bans', key: 'antibanrole', title: 'Rôles protégés contre les bans' }),
  roleListCommand({ name: 'antidelrole', description: 'Rôles impossibles à retirer aux membres', key: 'antidelrole', title: 'Rôles impossibles à retirer' }),
  roleListCommand({ name: 'noderank', description: 'Rôles conservés en cas de derank', key: 'noderank', title: 'Rôles conservés en cas de derank' }),
  roleListCommand({ name: 'roleboosters', description: 'Rôles donnés aux boosters du serveur', key: 'autoboost', title: 'Rôles des boosters', needManage: true }),
  roleListCommand({ name: 'autoroles', description: 'Rôles donnés aux nouveaux membres', key: 'roles', title: 'Rôles donnés aux nouveaux membres', needManage: true, source: autoroleConf, max: 10 }),
  {
    name: 'createrole', description: 'Créer un rôle sans permissions', category: 'salons', perms: [P.ManageRoles], usage: '<nom>',
    execute: async (ctx) => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const name = ctx.args.join(' ').trim().slice(0, 100);
      if (!name) throw new UserError(`Utilisation : \`${ctx.prefix}createrole <nom>\``);
      const role = await ctx.guild.roles.create({ name, permissions: [], reason: `Createrole par ${ctx.author.tag}` });
      return ctx.ok('Rôle créé', `Le rôle ${role} a été créé.`);
    }
  },
  {
    name: 'deleterole', description: 'Supprimer un rôle du serveur', category: 'salons', perms: [P.ManageRoles], usage: '<@role>',
    execute: async (ctx) => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const role = sr.checkRole(ctx, resolveRole(ctx.guild, ctx.args.join(' ')));
      const { name } = role;
      await role.delete(`Deleterole par ${ctx.author.tag}`);
      return ctx.ok('Rôle supprimé', `Le rôle **${name}** a été supprimé.`);
    }
  },
  {
    name: 'editrole', description: 'Modifier un rôle (nom, couleur, affichage, mention)', category: 'salons', perms: [P.ManageRoles], usage: '<@role>',
    execute: (ctx) => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const role = sr.checkRole(ctx, resolveRole(ctx.guild, ctx.args.join(' ')));
      return ctx.channel.send(sr.editPanel(role, ctx.author.id));
    }
  },
  {
    name: 'nickrole', description: 'Donner un rôle selon un texte présent dans le pseudo', category: 'salons', perms: [P.Administrator], usage: '<add|remove|clear|list> [texte] [@role]',
    execute: (ctx) => {
      if (!ctx.can([P.Administrator])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      const usage = `Utilisation : \`${ctx.prefix}nickrole <add/remove/clear/list> [texte] [@role]\``;
      const action = String(ctx.args[0] || 'list').toLowerCase();
      if (action === 'list' || action === 'liste') {
        return ctx.note('Rôles selon le pseudo', c.nick.map((n) => `\`${n.text}\` → <@&${n.role}>`).join('\n') || `*Aucun*\n-# ${usage}`);
      }
      if (action === 'clear' || action === 'vider') {
        c.nick = [];
        store.save();
        return ctx.ok('Nickrole', 'Liste vidée.');
      }
      if (action === 'add' || action === 'ajouter') {
        const rest = ctx.args.slice(1);
        const role = sr.checkAutoRole(ctx, resolveRole(ctx.guild, rest.pop()));
        const text = rest.join(' ').toLowerCase().replace(/`/g, '');
        if (!text) throw new UserError(usage);
        c.nick = c.nick.filter((n) => n.text !== text).concat({ text, role: role.id });
        store.save();
        return ctx.ok('Nickrole', `Les membres avec \`${text}\` dans leur pseudo recevront ${role}.`);
      }
      const rest = ctx.args.slice(1);
      if ((action !== 'remove' && action !== 'retirer') || !rest.length) throw new UserError(usage);
      const text = rest.join(' ').toLowerCase();
      c.nick = c.nick.filter((n) => n.text !== text);
      store.save();
      return ctx.ok('Nickrole', `\`${text.replace(/`/g, '')}\` retiré du nickrole.`);
    }
  },
  {
    name: 'limitrole', description: 'Limiter le nombre de membres pouvant avoir un rôle', category: 'salons', perms: [P.Administrator], usage: '<add|remove|clear|list> [@role] [nombre]',
    execute: (ctx) => {
      if (!ctx.can([P.Administrator])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      const usage = `Utilisation : \`${ctx.prefix}limitrole <add/remove/clear/list> [@role] [nombre]\``;
      const action = String(ctx.args[0] || 'list').toLowerCase();
      if (action === 'list' || action === 'liste') {
        return ctx.note('Rôles limités', Object.entries(c.limits).map(([id, n]) => `<@&${id}> : ${n} membre(s)`).join('\n') || '*Aucun*');
      }
      if (action === 'clear' || action === 'vider') {
        c.limits = {};
        store.save();
        return ctx.ok('Rôles limités', 'Toutes les limites sont retirées.');
      }
      const rest = ctx.args.slice(1);
      if (action === 'add' || action === 'ajouter') {
        const max = Number(rest.pop());
        const role = sr.checkRole(ctx, resolveRole(ctx.guild, rest.join(' ')));
        if (!Number.isInteger(max) || max < 1) throw new UserError(usage);
        c.limits[role.id] = max;
        store.save();
        return ctx.ok('Rôle limité', `${role} limité à **${max}** membre(s).`);
      }
      const role = resolveRole(ctx.guild, rest.join(' '));
      if ((action !== 'remove' && action !== 'retirer') || !role) throw new UserError(usage);
      delete c.limits[role.id];
      store.save();
      return ctx.ok('Limite retirée', `Limite retirée pour ${role}.`);
    }
  },
  {
    name: 'rolesave', description: 'Rendre les rôles aux membres qui reviennent sur le serveur', category: 'salons', perms: [P.Administrator], usage: '<on|off|@membre>',
    execute: (ctx) => {
      if (!ctx.can([P.Administrator])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      const arg = String(ctx.args[0] || '').toLowerCase();
      if (arg === 'on' || arg === 'off') {
        c.rolesave = arg === 'on';
        if (!c.rolesave) c.saved = {};
        store.save();
        return ctx.ok('Sauvegarde des rôles', `Sauvegarde des rôles ${c.rolesave ? 'activée' : 'désactivée'}.`);
      }
      const id = parseId(ctx.args[0]);
      if (id) return ctx.note(`Rôles sauvegardés de <@${id}>`, (c.saved[id] || []).map((r) => `<@&${r}>`).join(' ') || '*Aucun*');
      return ctx.note('Sauvegarde des rôles', `**Statut :** ${c.rolesave ? 'activée' : 'désactivée'}\n\`${ctx.prefix}rolesave on/off\` · \`${ctx.prefix}rolesave @membre\``);
    }
  },
  {
    name: 'temprole', description: 'Ajouter un rôle temporaire à un membre', category: 'salons', perms: [P.ManageRoles], usage: '<@membre> <@role> <durée>',
    execute: async (ctx) => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const c = sr.conf(ctx.guild.id);
      if (String(ctx.args[0] || '').toLowerCase() === 'list' || String(ctx.args[0] || '').toLowerCase() === 'liste') {
        return ctx.note('Rôles temporaires', c.temp.map((t) => `<@${t.user}> · <@&${t.role}> · fin <t:${Math.floor(t.until / 1000)}:R>`).join('\n') || '*Aucun*');
      }
      const usage = `Utilisation : \`${ctx.prefix}temprole <@membre> <@role> <durée (s/m/h/j)>\` ou \`${ctx.prefix}temprole list\``;
      if (ctx.args.length < 3) throw new UserError(usage);
      const ms = parseDuration(ctx.args[ctx.args.length - 1]);
      if (!ms || ms > 365 * 86400000) throw new UserError(usage);
      const { member, role } = await memberAndRole(ctx, ctx.args.slice(0, -1));
      if (sr.roleBlocked(ctx.guild.id, 'antiaddrole', role.id)) throw new UserError(`**${role.name}** ne peut pas être ajouté via cette commande.`);
      await member.roles.add(role, `Temprole par ${ctx.author.tag}`);
      c.temp = c.temp.filter((t) => !(t.user === member.id && t.role === role.id)).concat({ user: member.id, role: role.id, until: Date.now() + ms });
      store.save();
      return ctx.ok('Rôle temporaire ajouté', `${role} ajouté à ${member} pendant **${fmtDuration(ms)}**.`);
    }
  },
  {
    name: 'untemprole', description: 'Retirer un rôle temporaire avant sa fin', category: 'salons', perms: [P.ManageRoles], usage: '<@membre> <@role>',
    execute: async (ctx) => {
      if (!ctx.can([P.ManageRoles])) return deny(ctx);
      const { member, role } = await memberAndRole(ctx, ctx.args);
      const c = sr.conf(ctx.guild.id);
      if (!c.temp.some((t) => t.user === member.id && t.role === role.id)) throw new UserError("Ce membre n'a pas ce rôle temporaire.");
      if (sr.roleBlocked(ctx.guild.id, 'antidelrole', role.id)) throw new UserError(`**${role.name}** ne peut pas être retiré via cette commande.`);
      await member.roles.remove(role, `Untemprole par ${ctx.author.tag}`);
      c.temp = c.temp.filter((t) => !(t.user === member.id && t.role === role.id));
      store.save();
      return ctx.ok('Rôle temporaire retiré', `${role} retiré à ${member}.`);
    }
  }
];
