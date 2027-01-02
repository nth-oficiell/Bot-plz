const { version, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const {
  COLORS, payload, fmtDuration, parseId, resolveRole, resolveChannel, resolveUser, settings
} = require('../core');

const help = require('../help');
const { fiche, clean } = require('../kit');
const pages = require('../pages');

const show = (ctx, p) => ctx.channel.send(fiche(p));
// Une date, avec son ancienneté en gris dessous.
const date = (label, ms) => `**${label} :** <t:${Math.floor(ms / 1000)}:D>\n-# <t:${Math.floor(ms / 1000)}:R>`;
const oui = v => (v ? 'Oui' : 'Non');
const photo = url => url?.({ size: 256 }) || undefined;
const partie = (nom, lignes) => `**${nom}**\n${lignes.filter(Boolean).join('\n')}`;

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
      const prefix = require('../prefix'), me = ctx.client.user;
      return show(ctx, {
        title: clean(me.username, 80), side: photo(me.displayAvatarURL?.bind(me)),
        parts: [
          partie('Général', [`**Préfixe :** \`${ctx.prefix}\``, `**En ligne depuis :** ${fmtDuration(ctx.client.uptime)}`, `**Latence :** ${ctx.client.ws.ping} ms`]),
          partie('Serveurs et commandes', [`**Serveurs :** ${ctx.client.guilds.cache.size}`, `**Commandes :** ${prefix.names().length}`]),
          partie('Technique', [`**discord.js :** v${version}`, `-# Identifiant : ${me.id}`]),
        ],
      });
    }
  },
  {
    name: 'serverinfo', description: 'Afficher les informations du serveur', category: 'general',
    execute: ctx => {
      const g = ctx.guild;
      const ch = g.channels.cache;
      return show(ctx, {
        title: clean(g.name, 100), side: photo(g.iconURL?.bind(g)),
        parts: [
          partie('Général', [`**Propriétaire :** <@${g.ownerId}>`, date('Créé le', g.createdTimestamp), `-# Identifiant : ${g.id}`]),
          partie('Membres', [`**Membres :** ${g.memberCount}`, `**Boosts :** ${g.premiumSubscriptionCount || 0} (niveau ${g.premiumTier})`]),
          partie('Salons et rôles', [
            `**Salons :** ${ch.size} (${ch.filter(c => c.isTextBased()).size} textuels, ${ch.filter(c => c.isVoiceBased()).size} vocaux)`,
            `**Rôles :** ${g.roles.cache.size}`,
            `**Émojis :** ${g.emojis.cache.size}`,
          ]),
        ],
      });
    }
  },
  {
    name: 'userinfo', description: 'Afficher les informations d\'un membre', category: 'general', usage: '[@membre]',
    execute: async ctx => {
      const member = await targetMember(ctx, ctx.args[0]);
      if (!member) return ctx.fail('Membre introuvable.');
      const user = member.user;
      const roles = [...member.roles.cache.values()].filter(r => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position);
      const plus = roles.length > 15 ? ` et ${roles.length - 15} de plus` : '';
      return show(ctx, {
        title: clean(member.displayName, 80), side: photo((member.displayAvatarURL ? member : user).displayAvatarURL?.bind(member.displayAvatarURL ? member : user)),
        parts: [
          partie('Général', [`**Compte :** <@${user.id}> (${clean(user.tag, 60)})`, user.bot && '**Bot :** Oui', date('Compte créé le', user.createdTimestamp), `-# Identifiant : ${user.id}`]),
          partie('Sur le serveur', [member.joinedTimestamp && date('Arrivé le', member.joinedTimestamp)]),
          partie(`Rôles (${roles.length})`, [roles.length ? `${roles.slice(0, 15).map(r => `<@&${r.id}>`).join(' ')}${plus}` : '*aucun*']),
        ],
      });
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
      return show(ctx, {
        title: clean(role.name, 100),
        parts: [
          partie('Général', [`**Rôle :** <@&${role.id}>`, `**Couleur :** \`${role.hexColor}\``, date('Créé le', role.createdTimestamp), `-# Identifiant : ${role.id}`]),
          partie('Membres', [`**Membres :** ${role.members.size}`, `**Position :** ${role.position}`]),
          partie('Réglages', [`**Affiché à part :** ${oui(role.hoist)}`, `**Mentionnable :** ${oui(role.mentionable)}`, `**Géré par Discord :** ${oui(role.managed)}`]),
        ],
      });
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
      const all = [...ctx.guild.roles.cache.values()].filter(r => r.id !== ctx.guild.id).sort((a, b) => b.position - a.position);
      return pages.liste(ctx, `Rôles (${all.length})`, all.map(r => `<@&${r.id}> \`${r.id}\``));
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
      return ctx.note('Inviter le bot', `[Clique ici pour inviter le bot](${url})\n\n\`${url}\``);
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
      return ctx.note(`Membres trouvés (${members.length})`, members.slice(0, 20).map(m => `<@${m.id}> \`${m.user.tag}\``).join('\n'));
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
        lines.push(`**${cat.name}**`, ...(kids.length ? kids.map(c => `<#${c.id}>`) : ['*Aucun salon*']));
      }
      const orphans = all.filter(c => !c.parentId && c.type !== ChannelType.GuildCategory);
      if (orphans.length) lines.push('**Sans catégorie**', ...orphans.map(c => `<#${c.id}>`));
      return pages.liste(ctx, `Salons (${all.length})`, lines, '*Aucun salon.*');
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
      return pages.liste(ctx, `Boosters (${boosters.length})`, boosters.map(m => `<@${m.id}> depuis <t:${Math.floor(m.premiumSinceTimestamp / 1000)}:R>`));
    }
  },
  {
    name: 'support', description: 'Afficher le serveur support du bot', category: 'general',
    execute: ctx => ctx.note('Support', 'Serveur support : https://discord.gg/glowbots')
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
      return pages.liste(ctx, `Membres avec ${role.name} (${members.length})`, members.map(m => `<@${m.id}> \`${m.user.tag}\``));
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
