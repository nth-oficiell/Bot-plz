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
      const rawArg = (ctx.args[0] || '').toLowerCase();
      const q = rawArg.startsWith(p) ? rawArg.slice(p.length) : rawArg;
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
  },
  {
    name: 'search', description: 'Rechercher une commande par nom, alias ou description', category: 'general', usage: '<recherche>',
    execute: ctx => {
      const prefix = require('../prefix');
      const aliases = require('../aliases');
      const raw = (ctx.args.join(' ') || '').trim();
      if (!raw) return ctx.fail(`Utilisation : \`${ctx.prefix}search <nom, alias ou mot-clé>\``);
      const q = raw.toLowerCase().replace(/^[^a-z0-9]+/, '');
      if (!q) return ctx.fail('Recherche invalide.');
      const exact = prefix.get(aliases.resolve(q));
      if (exact) return ctx.channel.send(help.renderCommand(ctx.prefix, ctx.author.id, exact.name, ctx.guild));
      const matches = prefix.list().filter(c => c.name.includes(q) || String(c.description || '').toLowerCase().includes(q) || aliases.of(c.name).some(a => a.includes(q))).slice(0, 10);
      if (!matches.length) return ctx.note('Recherche de commandes', `Aucune commande trouvée pour \`${q.slice(0, 50)}\`.`);
      const lines = matches.map(c => `**${ctx.prefix}${c.name}**${c.usage ? ` \`${c.usage}\`` : ''} — ${c.description}`);
      if (matches.length === 10) lines.push('… affine ta recherche pour voir moins de résultats.');
      return ctx.note(`Commandes trouvées (${matches.length})`, lines.join('\n'));
    }
  },
  {
    name: 'uptime', description: 'Afficher depuis combien de temps le bot est en ligne', category: 'general',
    execute: ctx => ctx.note('Uptime', `Le bot est en ligne depuis **${fmtDuration(ctx.client.uptime)}**.`)
  },
  {
    name: 'membercount', description: 'Afficher le nombre de membres du serveur', category: 'general',
    execute: ctx => {
      const members = [...ctx.guild.members.cache.values()];
      const bots = members.filter(m => m.user?.bot).length;
      const humans = members.length - bots;
      const boosters = members.filter(m => m.premiumSinceTimestamp).length;
      return ctx.note('Membres du serveur', [
        `**Total :** ${ctx.guild.memberCount}`,
        `**Membres :** ${humans}`,
        `**Bots :** ${bots}`,
        `**Boosters :** ${boosters}`
      ].join('\n'));
    }
  },
  {
    name: 'boosters', description: 'Lister les boosters du serveur', category: 'general',
    execute: ctx => {
      const boosters = [...ctx.guild.members.cache.values()].filter(m => m.premiumSinceTimestamp).sort((a, b) => (a.premiumSinceTimestamp || 0) - (b.premiumSinceTimestamp || 0));
      if (!boosters.length) return ctx.note('Boosters', "Ce serveur n'a aucun booster actif.");
      const lines = boosters.slice(0, 40).map(m => `- <@${m.id}> · depuis <t:${Math.floor(m.premiumSinceTimestamp / 1000)}:R>`);
      if (boosters.length > 40) lines.push(`… et ${boosters.length - 40} autre(s).`);
      return ctx.note(`Boosters (${boosters.length})`, lines.join('\n'));
    }
  },
  {
    name: 'support', description: 'Afficher le serveur support du bot', category: 'general',
    execute: ctx => ctx.note('Support', 'Serveur support : https://discord.gg/qc66WNmGfx')
  },
  {
    name: 'servericon', description: 'Afficher l\'icône du serveur', category: 'general',
    execute: ctx => {
      const url = ctx.guild.iconURL({ size: 1024, extension: 'png' });
      if (!url) return ctx.fail("Ce serveur n'a pas d'icône.");
      return ctx.send({ title: `Icône de ${ctx.guild.name}`, body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'roleicon', description: 'Afficher l\'icône d\'un rôle', category: 'general', usage: '<@role>',
    execute: ctx => {
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail('Rôle introuvable. Exemple : `+roleicon @VIP`.');
      const url = typeof role.iconURL === 'function' ? role.iconURL({ size: 512, extension: 'png' }) : null;
      if (!url) return ctx.fail("Ce rôle n'a pas d'icône.");
      return ctx.send({ title: `Icône du rôle ${role.name}`, body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  },
  {
    name: 'membersrole', description: 'Lister les membres ayant un rôle', category: 'general', usage: '<@role>',
    execute: async ctx => {
      const role = resolveRole(ctx.guild, ctx.args[0]);
      if (!role) return ctx.fail('Rôle introuvable. Exemple : `+membersrole @VIP`.');
      if (ctx.guild.members.cache.size < ctx.guild.memberCount) await ctx.guild.members.fetch().catch(() => {});
      const members = [...role.members.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
      if (!members.length) return ctx.note(`Membres avec ${role.name}`, 'Aucun membre ne possède ce rôle.');
      const lines = members.slice(0, 50).map(m => `- <@${m.id}> · \`${m.user.tag}\``);
      if (members.length > 50) lines.push(`… et ${members.length - 50} autre(s).`);
      return ctx.note(`Membres avec ${role.name} (${members.length})`, lines.join('\n').slice(0, 3900));
    }
  },
  {
    name: 'firstmessage', description: 'Donner le lien du premier message du salon', category: 'general', usage: '[#salon]',
    execute: async ctx => {
      const ch = ctx.args[0] ? resolveChannel(ctx.guild, ctx.args[0]) : ctx.channel;
      if (!ch || typeof ch.messages?.fetch !== 'function') return ctx.fail('Salon textuel introuvable.');
      const first = await ch.messages.fetch({ after: '0', limit: 1 }).then(c => c.first()).catch(() => null);
      if (!first) return ctx.fail('Impossible de trouver le premier message de ce salon.');
      const preview = String(first.content || '*Sans texte*').replace(/\s+/g, ' ').slice(0, 150);
      return ctx.note('Premier message', `**Auteur :** <@${first.author?.id}>\n**Envoyé :** <t:${Math.floor(first.createdTimestamp / 1000)}:R>\n**Aperçu :** ${preview}\n\n[Aller au message](${first.url})`);
    }
  },
  {
    name: 'enlarge', description: 'Afficher un émoji personnalisé en grand', category: 'general', usage: '<émoji>',
    execute: ctx => {
      const m = ctx.args.join(' ').match(/<(a?):(\w{2,32}):(\d{17,20})>/);
      if (!m) return ctx.fail('Donne un émoji personnalisé. Exemple : `+enlarge :monemoji:`.');
      const url = `https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? 'gif' : 'png'}?size=512`;
      return ctx.send({ title: `Émoji ${m[2]}`, body: `[Lien direct](${url})`, image: url, color: COLORS.blue });
    }
  }
];
