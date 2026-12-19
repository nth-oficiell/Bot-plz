const { version, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const {
  COLORS, payload, fmtDuration, parseId, resolveRole, resolveChannel, resolveUser, settings
} = require('../core');

const help = require('../help');

async function targetMember(ctx, arg) {
  if (!arg) return ctx.member;
  const id = parseId(arg);
  if (id) return await ctx.guild.members.fetch(id).catch(() => null);
  const q = arg.toLowerCase();
  return ctx.guild.members.cache.find(m => m.user.username.toLowerCase() === q || m.displayName.toLowerCase() === q)
    || ctx.guild.members.cache.find(m => m.user.username.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)) || null;
}

module.exports = [
  {
    name: 'help', description: 'Afficher toutes les commandes ou l\'aide d\'une commande', category: 'general',
    execute: async ctx => {
      const prefix = require('../prefix');
      const p = settings.getPrefix(ctx.guild.id);
      const q = (ctx.args[0] || '').toLowerCase();
      if (q && help.CATS[q]) return ctx.channel.send(help.renderCategory(p, ctx.author.id, q, ctx.guild));
      if (q) {
        const cmd = prefix.get(q);
        if (!cmd) return ctx.fail(`Commande inconnue. Utilise \`${p}help\` pour voir la liste.`);
        return ctx.channel.send(help.renderCommand(p, ctx.author.id, cmd.name, ctx.guild));
      }
      return ctx.channel.send(help.renderHome(p, ctx.author.id, ctx.guild));
    }
  },
  {
    name: 'ping', description: 'Afficher la latence du bot et son uptime', category: 'general',
    execute: ctx => ctx.ok('Pong', `**Passerelle :** \`${ctx.client.ws.ping} ms\`\n**Uptime :** \`${fmtDuration(ctx.client.uptime)}\``)
  },
  {
    name: 'botinfo', description: 'Afficher les informations du bot', category: 'general',
    execute: ctx => {
      const prefix = require('../prefix');
      return ctx.note('Informations du bot', [
        `**Nom :** ${ctx.client.user.tag}`,
        `**ID :** \`${ctx.client.user.id}\``,
        `**Serveurs :** ${ctx.client.guilds.cache.size}`,
        `**Commandes :** ${prefix.names().length}`,
        `**Préfixe :** \`${ctx.prefix}\``,
        `**Uptime :** ${fmtDuration(ctx.client.uptime)}`,
        `**Latence :** \`${ctx.client.ws.ping} ms\``,
        `**discord.js :** \`v${version}\``
      ].join('\n'));
    }
  },
  {
    name: 'uptime', description: 'Afficher depuis combien de temps le bot est en ligne', category: 'general',
    execute: ctx => ctx.ok('Uptime', `Le bot est en ligne depuis \`${fmtDuration(ctx.client.uptime)}\`.`)
  },
  {
    name: 'serverinfo', description: 'Afficher les informations du serveur', category: 'general',
    execute: ctx => {
      const g = ctx.guild;
      const ch = g.channels.cache;
      return ctx.note('Informations du serveur', [
        `**Nom :** ${g.name}`,
        `**ID :** \`${g.id}\``,
        `**Propriétaire :** <@${g.ownerId}>`,
        `**Membres :** ${g.memberCount}`,
        `**Salons :** ${ch.size} (${ch.filter(c => c.isTextBased()).size} textuels, ${ch.filter(c => c.isVoiceBased()).size} vocaux)`,
        `**Rôles :** ${g.roles.cache.size}`,
        `**Émojis :** ${g.emojis.cache.size}`,
        `**Boosts :** ${g.premiumSubscriptionCount || 0} (niveau ${g.premiumTier})`,
        `**Créé le :** <t:${Math.floor(g.createdTimestamp / 1000)}:D> (<t:${Math.floor(g.createdTimestamp / 1000)}:R>)`
      ].join('\n'));
    }
  },
  {
    name: 'membercount', description: 'Afficher le nombre de membres du serveur', category: 'general',
    execute: ctx => {
      const g = ctx.guild;
      const cached = g.members.cache;
      const bots = cached.filter(m => m.user.bot).size;
      const humans = cached.filter(m => !m.user.bot).size;
      return ctx.note('Nombre de membres', `**Total :** ${g.memberCount}\n**Humains (en cache) :** ${humans}\n**Bots (en cache) :** ${bots}`);
    }
  },
  {
    name: 'userinfo', description: 'Afficher les informations d\'un membre', category: 'general', usage: '[@membre]',
    execute: async ctx => {
      const member = await targetMember(ctx, ctx.args[0]);
      if (!member) return ctx.fail('Membre introuvable.');
      const user = member.user;
      const roles = member.roles.cache.filter(r => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position).map(r => `<@&${r.id}>`).slice(0, 15).join(', ') || 'Aucun';
      const lines = [
        `**Utilisateur :** ${user.tag} (<@${user.id}>)`,
        `**ID :** \`${user.id}\``,
        `**Compte créé :** <t:${Math.floor(user.createdTimestamp / 1000)}:D> (<t:${Math.floor(user.createdTimestamp / 1000)}:R>)`,
        `**Bot :** ${user.bot ? 'Oui' : 'Non'}`,
        `**Pseudo serveur :** ${member.displayName}`
      ];
      if (member.joinedTimestamp) lines.push(`**A rejoint :** <t:${Math.floor(member.joinedTimestamp / 1000)}:D> (<t:${Math.floor(member.joinedTimestamp / 1000)}:R>)`);
      lines.push(`**Rôles (${Math.max(0, member.roles.cache.size - 1)}) :** ${roles}`);
      return ctx.note('Informations du membre', lines.join('\n'));
    }
  },
  {
    name: 'avatar', description: 'Afficher l\'avatar d\'un membre', category: 'general', usage: '[@membre]',
    execute: async ctx => {
      const user = ctx.args[0] ? await resolveUser(ctx.client, ctx.args[0]).catch(() => null) : ctx.author;
      if (!user) return ctx.fail('Utilisateur introuvable.');
      const url = user.displayAvatarURL({ size: 1024, extension: 'png' });
      return ctx.send({ title: `Avatar de ${user.username}`, body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'banner', description: 'Afficher la bannière d\'un utilisateur', category: 'general', usage: '[@membre]',
    execute: async ctx => {
      const target = ctx.args[0] ? await resolveUser(ctx.client, ctx.args[0]).catch(() => null) : ctx.author;
      if (!target) return ctx.fail('Utilisateur introuvable.');
      const user = await ctx.client.users.fetch(target.id, { force: true }).catch(() => null);
      const url = user?.bannerURL({ size: 1024 });
      if (!url) return ctx.fail("Cet utilisateur n'a pas de bannière.");
      return ctx.send({ title: `Bannière de ${user.username}`, body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'roleinfo', description: 'Afficher les informations d\'un rôle', category: 'general', usage: '<@role>',
    execute: ctx => {
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail('Rôle introuvable. Exemple : `+roleinfo @Membre`.');
      return ctx.note('Informations du rôle', [
        `**Nom :** ${role.name} (<@&${role.id}>)`,
        `**ID :** \`${role.id}\``,
        `**Couleur :** \`${role.hexColor}\``,
        `**Membres :** ${role.members.size}`,
        `**Position :** ${role.position}`,
        `**Affiché séparément :** ${role.hoist ? 'Oui' : 'Non'}`,
        `**Mentionnable :** ${role.mentionable ? 'Oui' : 'Non'}`,
        `**Géré par Discord :** ${role.managed ? 'Oui' : 'Non'}`,
        `**Créé le :** <t:${Math.floor(role.createdTimestamp / 1000)}:D>`
      ].join('\n'));
    }
  },
  {
    name: 'channelinfo', description: 'Afficher les informations d\'un salon', category: 'general', usage: '[#salon]',
    execute: ctx => {
      const ch = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0]) : ctx.channel;
      if (!ch) return ctx.fail('Salon introuvable.');
      const lines = [
        `**Nom :** ${ch.name} (<#${ch.id}>)`,
        `**ID :** \`${ch.id}\``,
        `**Type :** ${ch.type}`,
        `**Catégorie :** ${ch.parentId ? `<#${ch.parentId}>` : 'Aucune'}`,
        `**Créé le :** <t:${Math.floor(ch.createdTimestamp / 1000)}:D>`
      ];
      if (ch.isTextBased?.()) {
        lines.push(`**Sujet :** ${ch.topic || '*Aucun*'}`);
        lines.push(`**Slowmode :** ${ch.rateLimitPerUser || 0}s`);
      }
      if (ch.isVoiceBased?.()) lines.push(`**Limite :** ${ch.userLimit || 'illimitée'}`);
      return ctx.note('Informations du salon', lines.join('\n'));
    }
  },
  {
    name: 'roles', description: 'Lister les rôles du serveur', category: 'general',
    execute: ctx => {
      const list = ctx.guild.roles.cache.sort((a, b) => b.position - a.position).map(r => `<@&${r.id}> · \`${r.id}\``).slice(0, 45);
      return ctx.note(`Rôles (${ctx.guild.roles.cache.size})`, list.join('\n') || 'Aucun rôle.');
    }
  },
  {
    name: 'emojis', description: 'Lister les émojis personnalisés du serveur', category: 'general',
    execute: ctx => {
      const list = ctx.guild.emojis.cache.map(e => `${e} \`${e.name}\``).slice(0, 45);
      return ctx.note(`Émojis (${ctx.guild.emojis.cache.size})`, list.join(' · ') || 'Aucun émoji personnalisé.');
    }
  },
  {
    name: 'stats', description: 'Afficher les statistiques détaillées du serveur', category: 'general',
    execute: ctx => {
      const g = ctx.guild;
      const ch = [...g.channels.cache.values()];
      const m = [...g.members.cache.values()];
      const online = m.filter(x => x.presence && x.presence.status !== 'offline').length;
      const boosts = g.premiumSubscriptionCount || 0;
      return ctx.note('Statistiques du serveur', [
        `**Membres :** ${g.memberCount} · **En ligne (cache) :** ${online}`,
        `**Humains (cache) :** ${m.filter(x => !x.user.bot).length} · **Bots :** ${m.filter(x => x.user.bot).length}`,
        `**Salons :** ${ch.length} · **Textuels :** ${ch.filter(c => c.type === 0 || c.type === 5).length} · **Vocaux :** ${ch.filter(c => c.type === 2 || c.type === 13).length}`,
        `**Catégories :** ${ch.filter(c => c.type === 4).length} · **Rôles :** ${g.roles.cache.size}`,
        `**Émojis :** ${g.emojis.cache.size} · **Stickers :** ${g.stickers?.cache?.size || 0}`,
        `**Boosts :** ${boosts} (niveau ${g.premiumTier})`,
        `**Niveau de vérification :** ${g.verificationLevel}`,
        `**Créé le :** <t:${Math.floor(g.createdTimestamp / 1000)}:R>`
      ].join('\n'));
    }
  },
  {
    name: 'boosters', description: 'Lister les boosters du serveur', category: 'general',
    execute: ctx => {
      const list = ctx.guild.members.cache.filter(m => m.premiumSince).sort((a, b) => a.premiumSinceTimestamp - b.premiumSinceTimestamp);
      const lines = list.first(40).map(m => `- <@${m.id}> depuis <t:${Math.floor(m.premiumSinceTimestamp / 1000)}:R>`);
      return ctx.note('Boosters du serveur', `**Niveau :** ${ctx.guild.premiumTier} · **Boosts :** ${ctx.guild.premiumSubscriptionCount || 0}\n\n${lines.join('\n') || '*Aucun booster actuellement.*'}`);
    }
  },
  {
    name: 'inviteinfo', description: 'Afficher les informations d\'une invitation Discord', category: 'general', usage: '<code>',
    execute: async ctx => {
      const raw = ctx.args[0];
      if (!raw) return ctx.fail('Utilisation : `+inviteinfo <code ou lien>`');
      const code = raw.replace(/^https?:\/\/(www\.)?(discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\//i, '').split(/[?#/]/)[0];
      if (!code) return ctx.fail("Code d'invitation invalide.");
      let inv;
      try { inv = await ctx.client.fetchInvite(code); } catch { return ctx.fail('Invitation invalide ou expirée.'); }
      return ctx.note("Informations de l'invitation", [
        `**Code :** \`${inv.code}\``,
        `**Serveur :** ${inv.guild?.name ?? 'Inconnu'}${inv.guild?.id ? ` (\`${inv.guild.id}\`)` : ''}`,
        `**Salon :** ${inv.channel ? `${inv.channel.name ?? inv.channel.id}` : 'Inconnu'}`,
        `**Créée par :** ${inv.inviter ? `${inv.inviter.tag}` : 'Inconnu'}`,
        `**Utilisations :** ${inv.uses ?? 0}${inv.maxUses ? `/${inv.maxUses}` : ''}`,
        `**Expire :** ${inv.expiresTimestamp ? `<t:${Math.floor(inv.expiresTimestamp / 1000)}:R>` : 'jamais'}`
      ].join('\n'));
    }
  },
  {
    name: 'botinvite', description: 'Obtenir le lien d\'invitation du bot', category: 'general',
    execute: ctx => {
      const url = `https://discord.com/oauth2/authorize?client_id=${ctx.client.user.id}&permissions=8&scope=bot+applications.commands`;
      return ctx.note('Inviter le bot', `[Cliquez ici pour inviter le bot](${url})\n\n\`${url}\``);
    }
  },
  {
    name: 'servericon', description: 'Afficher l\'icône du serveur', category: 'general',
    execute: ctx => {
      const url = ctx.guild.iconURL({ size: 1024 });
      if (!url) return ctx.fail("Ce serveur n'a pas d'icône.");
      return ctx.send({ title: 'Icône du serveur', body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'serverbanner', description: 'Afficher la bannière du serveur', category: 'general',
    execute: ctx => {
      const url = ctx.guild.bannerURL({ size: 1024 });
      if (!url) return ctx.fail("Ce serveur n'a pas de bannière.");
      return ctx.send({ title: 'Bannière du serveur', body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'ids', description: 'Afficher les identifiants du serveur et des éléments mentionnés', category: 'general', usage: '[@membre] [@role] [#salon]',
    execute: ctx => {
      const lines = [
        `**Serveur :** \`${ctx.guild.id}\``,
        `**Salon :** \`${ctx.channel.id}\``,
        `**Auteur :** <@${ctx.author.id}> · \`${ctx.author.id}\``
      ];
      for (const arg of ctx.args) {
        const id = parseId(arg);
        if (arg.startsWith('<@&')) lines.push(`**Rôle :** <@&${id}> · \`${id}\``);
        else if (arg.startsWith('<#') || ctx.guild.channels.cache.has(id)) lines.push(`**Salon :** <#${id}> · \`${id}\``);
        else if (arg.startsWith('<@') || ctx.guild.members.cache.has(id)) lines.push(`**Membre :** <@${id}> · \`${id}\``);
        else lines.push(`**Valeur :** \`${arg.replace(/`/g, '')}\``);
      }
      return ctx.note('Identifiants', lines.join('\n'));
    }
  },
  {
    name: 'perms', description: 'Afficher les permissions principales d\'un membre', category: 'general', usage: '[@membre]',
    execute: async ctx => {
      const member = await targetMember(ctx, ctx.args[0]);
      if (!member) return ctx.fail('Ce membre n\'est pas sur le serveur.');
      const list = [
        ['Administrateur', P.Administrator], ['Gérer le serveur', P.ManageGuild], ['Gérer les rôles', P.ManageRoles],
        ['Gérer les salons', P.ManageChannels], ['Gérer les messages', P.ManageMessages], ['Gérer les pseudos', P.ManageNicknames],
        ['Expulser des membres', P.KickMembers], ['Bannir des membres', P.BanMembers], ['Exclure temporairement', P.ModerateMembers],
        ['Déplacer des membres', P.MoveMembers], ['Rendre sourd', P.DeafenMembers], ['Mentionner @everyone', P.MentionEveryone],
        ['Gérer les webhooks', P.ManageWebhooks]
      ];
      const lines = list.map(([label, perm]) => `${member.permissions.has(perm) ? 'Oui' : 'Non'} — ${label}`);
      return ctx.note(`Permissions de ${member.user.username}`, lines.join('\n'));
    }
  },
  {
    name: 'finduser', description: 'Rechercher un membre du serveur par son nom', category: 'general', usage: '<recherche>',
    execute: async ctx => {
      const q = (ctx.args.join(' ') || '').trim();
      if (!q) return ctx.fail('Utilisation : `+finduser <nom ou pseudo>`');
      let members = [];
      try {
        const res = await ctx.guild.members.fetch({ query: q, limit: 20 });
        members = [...res.values()];
      } catch {
        const ql = q.toLowerCase();
        members = [...ctx.guild.members.cache.filter(m => `${m.user.username} ${m.displayName} ${m.id}`.toLowerCase().includes(ql)).values()].slice(0, 20);
      }
      if (!members.length) return ctx.note('Recherche de membres', `Aucun membre trouvé pour \`${q.slice(0, 50)}\`.`);
      return ctx.note(`Membres trouvés (${members.length})`, members.slice(0, 20).map(m => `- <@${m.id}> · \`${m.user.tag}\` · ${m.displayName}`).join('\n'));
    }
  },
  {
    name: 'channels', description: 'Lister les salons du serveur', category: 'general',
    execute: ctx => {
      const all = [...ctx.guild.channels.cache.values()].sort((a, b) => (a.rawPosition ?? a.position ?? 0) - (b.rawPosition ?? b.position ?? 0));
      const cats = all.filter(c => c.type === ChannelType.GuildCategory);
      const lines = [];
      for (const cat of cats) {
        const kids = all.filter(c => c.parentId === cat.id);
        lines.push(`**${cat.name}**\n${kids.length ? kids.map(c => `- <#${c.id}>`).join(' ') : '*Aucun salon*'}`);
      }
      const orphans = all.filter(c => !c.parentId && c.type !== ChannelType.GuildCategory);
      if (orphans.length) lines.push(`**Sans catégorie**\n${orphans.map(c => `- <#${c.id}>`).join(' ')}`);
      return ctx.note(`Salons (${all.length})`, lines.join('\n\n').slice(0, 3900) || '*Aucun salon.*');
    }
  },
  {
    name: 'pins', description: 'Lister les messages épinglés du salon', category: 'general',
    execute: async ctx => {
      if (typeof ctx.channel.messages?.fetchPinned !== 'function') return ctx.fail('Cette commande ne fonctionne que dans un salon textuel.');
      const pinned = await ctx.channel.messages.fetchPinned().catch(() => null);
      if (!pinned) return ctx.fail('Impossible de récupérer les messages épinglés.');
      const list = [...pinned.values()].slice(0, 25);
      const lines = list.map(m => {
        const url = m.url || `https://discord.com/channels/${ctx.guild.id}/${ctx.channel.id}/${m.id}`;
        const text = String(m.content || '*Sans texte*').replace(/\s+/g, ' ').slice(0, 60);
        return `- [${text}](${url}) — <@${m.author?.id}>`;
      });
      return ctx.note(`Messages épinglés (${pinned.size})`, lines.join('\n').slice(0, 3900) || '*Aucun message épinglé.*');
    }
  }
];
