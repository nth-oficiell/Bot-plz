const { version, ChannelType } = require('discord.js');
const {
  P, COLORS, botconfig, respond, ok, fail, note, fmtDuration, parseHex, payload, hasModAccess
} = require('../slash-core');

const CATEGORIES = [
  { name: 'Informations', value: 'info' },
  { name: 'Utilitaires', value: 'utilitaires' },
  { name: 'Protection du serveur', value: 'protection' },
  { name: 'Fun', value: 'fun' }
];

const defs = {};

defs.help = {
  name: 'help',
  description: 'Afficher la liste des commandes ou l\'aide d\'une commande',
  category: 'info',
  options: b => b
    .addStringOption(o => o.setName('commande').setDescription('Nom de la commande').setAutocomplete(true))
    .addStringOption(o => o.setName('categorie').setDescription('Catégorie de commandes').addChoices(...CATEGORIES)),
  autocomplete: i => {
    const q = i.options.getFocused().toLowerCase();
    const prefix = require('../owner').guildPrefix(i.guildId);
    const all = require('./index').all(true);
    return i.respond(all.filter(c => c.name.includes(q)).slice(0, 25).map(c => ({
      name: `${prefix}${c.name} - ${c.description}`.slice(0, 100),
      value: c.name
    })));
  },
  execute: i => {
    const slash = require('./index');
    const prefix = require('../owner').guildPrefix(i.guildId);
    const all = slash.all(true);
    const requested = (i.options.getString('commande') || '').replace(/^[+/]/, '').toLowerCase();
    if (requested) {
      const c = all.find(x => x.name === requested);
      if (!c) return fail(i, 'Commande introuvable.');
      return note(i, `${prefix}${c.name}`, `${c.description}\n\n**Catégorie :** ${slash.LABELS[c.category] || c.category}`);
    }
    const category = i.options.getString('categorie');
    if (category) {
      const list = all.filter(c => c.category === category);
      return respond(i, {
        title: `Commandes - ${slash.LABELS[category] || category} (${list.length})`,
        body: list.map(c => `\`${prefix}${c.name}\` : ${c.description}`).join('\n'),
        color: COLORS.blue,
        ephemeral: true
      });
    }
    const groups = Object.entries(slash.LABELS)
      .map(([key, label]) => `**${label}** : ${all.filter(c => c.category === key).length} commande(s)`)
      .join('\n');
    return respond(i, {
      title: 'Aide',
      body: `Toutes les commandes s'utilisent avec le préfixe \`${prefix}\` (ex. \`${prefix}help onepage\`), sauf \`/mybot\`.\n\n${groups}\n\n**Total : ${prefixTotal()} commandes préfixe + \`/mybot\`**`,
      color: COLORS.blue,
      ephemeral: true,
      footer: 'Glow Bots • Gestion'
    });
  }
};

defs.search = {
  name: 'search',
  description: "Rechercher une commande : usage, alias, catégorie et permission",
  category: 'info',
  options: b => b
    .addStringOption(o => o.setName('commande').setDescription('Nom, alias ou mot-clé de la commande').setRequired(true)),
  execute: i => {
    const container = require('./../container');
    const aliases = require('../aliases');
    const prefix = require('../owner').guildPrefix(i.guild?.id) || botconfig.get().prefix || '+';
    const raw = String(i.options.getString('commande') || '').trim();
    const query = raw.replace(/^[+/&!?.\-]+/, '').split(/\s+/)[0].toLowerCase();
    if (!query) return fail(i, `Utilisation : \`${prefix}search <commande>\``);

    const index = container.commandIndex();
    const name = aliases.resolve(query);
    const found = index.get(name);

    if (found) {
      const list = aliases.of(found.name);
      const lines = found.entries.map(e => `${prefix}${found.name}${e.usage ? ' ' + e.usage : ''}\n${e.desc}`);
      const level = i.guild ? require('../store').peek(i.guild.id, 'perms')?.levels?.[found.name] : undefined;
      const info = [
        `Catégorie  : ${found.category}`,
        `Alias      : ${list.length ? list.map(a => `${prefix}${a}`).join(', ') : 'aucun'}`
      ];
      if (level !== undefined) info.push(`Permission : ${level === 0 ? 'public' : `niveau ${level}`}`);
      const body = [
        '```',
        lines.join('\n\n'),
        '',
        ...info,
        '```'
      ];
      if (name !== query) body.push(`-# \`${prefix}${query}\` est un alias de \`${prefix}${found.name}\``);
      body.push('-# `<x>` obligatoire · `[x]` facultatif');
      return respond(i, { title: `Commande : ${prefix}${found.name}`, body: body.join('\n'), color: COLORS.blue, ephemeral: false });
    }

    // Pas de commande exacte : suggestions par nom, alias ou description
    const hits = [];
    for (const c of index.values()) {
      const al = aliases.of(c.name);
      const text = c.entries.map(e => e.desc).join(' ').toLowerCase();
      let score = 0;
      if (c.name.startsWith(query)) score = 3;
      else if (al.some(a => a.startsWith(query))) score = 3;
      else if (c.name.includes(query) || al.some(a => a.includes(query))) score = 2;
      else if (query.length >= 3 && text.includes(query)) score = 1;
      if (score) hits.push({ c, score });
    }
    hits.sort((a, b) => b.score - a.score || a.c.name.localeCompare(b.c.name));
    if (!hits.length) return fail(i, `Aucune commande trouvée pour \`${query}\`.\nUtilise \`${prefix}help\` pour voir la liste des commandes.`, 'Introuvable');
    const top = hits.slice(0, 10);
    const body = '```\n' + top.map(({ c }) => `${prefix}${c.name}`).join('\n') + '\n```';
    const more = hits.length > top.length ? `\n-# ${hits.length - top.length} autre(s) résultat(s), précise ta recherche` : '';
    return respond(i, {
      title: `Résultats pour « ${query} »`,
      body: `${body}${more}\n-# Utilise \`${prefix}search <commande>\` pour le détail d'une commande`,
      color: COLORS.blue, ephemeral: false
    });
  }
};

// Toutes les commandes préfixe du bot, groupées par thème (noms sans le préfixe)
function prefixGroups() {
  const slash = require('./index');
  const ownerMod = require('../owner');
  const salonsroles = require('../salonsroles');
  const utility = require('../utility');
  const all = slash.all(true);
  const labels = { ...slash.LABELS, giveaway: 'Giveaway' };
  const groups = [];
  const seen = new Set();
  const add = (label, names) => {
    const list = [];
    for (const n of names) {
      if (!n || seen.has(n)) continue;
      seen.add(n);
      list.push(n);
    }
    if (list.length) groups.push({ label, names: list });
  };
  for (const [key, label] of Object.entries(labels)) add(label, all.filter(c => c.category === key).map(c => c.name));
  add('Autres', all.filter(c => !labels[c.category]).map(c => c.name));
  const tickets = ['ticket', 'claim', 'unclaim', 'close', 'reopen', 'rename', 'transcript', 'stars', 'ticketadd', 'ticketremove', 'modmail', 'reply', 'closemail'];
  add('Gestion des tickets', tickets);
  add('Salons et rôles', [...salonsroles.COMMANDS, 'rolemenu', 'compteur']);
  add('Prison', ['prison', 'jail', 'unjail']);
  add('Owner et Buyer', ['owner', 'buyer', 'buyeradd', 'buyerremove', 'buyerinfo', 'buyerclear']);
  add('Owner (staff)', [...ownerMod.OWNER_COMMANDS]);
  add('Configuration (staff)', [...ownerMod.CONFIG_COMMANDS]);
  add('Utilitaires (messages et émojis)', [...utility.COMMANDS]);
  return groups;
}

function prefixTotal(groups = prefixGroups()) {
  return groups.reduce((n, g) => n + g.names.length, 0);
}

defs.onepage = {
  name: 'onepage',
  description: 'Afficher toutes les commandes du bot sur une seule page',
  category: 'info',
  execute: i => {
    const slash = require('./index');
    const all = slash.all(true);
    const tickets = ['ticket', 'claim', 'unclaim', 'close', 'reopen', 'rename', 'transcript', 'stars', 'ticketadd', 'ticketremove'];
    const normal = all.filter(c => !slash.defs[c.name]?.prefixOnly);
    const prefixOnly = all.filter(c => slash.defs[c.name]?.prefixOnly);
    const prefix = botconfig.get().prefix || '+';
    const line = list => list.map(c => `${prefix}${c.name}`).join(' · ');
    const groups = Object.entries(slash.LABELS).map(([key, label]) => {
      const list = normal.filter(c => c.category === key).sort((a, b) => a.name.localeCompare(b.name));
      if (!list.length) return null;
      return `__**${label}**__\n${line(list)}`;
    }).filter(Boolean);
    const known = new Set(Object.keys(slash.LABELS));
    const extra = normal.filter(c => !known.has(c.category)).sort((a, b) => a.name.localeCompare(b.name));
    if (extra.length) groups.push(`__**Autres**__\n${line(extra)}`);
    if (prefixOnly.length) groups.push(`__**Giveaway**__\n${line(prefixOnly)}`);
    groups.push(`__**Gestion des tickets**__\n${tickets.map(t => `${prefix}${t}`).join(' · ')}`);
    const body = groups.join('\n');
    return respond(i, { title: 'Toutes les commandes', body, color: COLORS.blue, footer: 'NexStudio • Gestion', ephemeral: false });
  }
};

defs.ping = {
  name: 'ping',
  description: 'Afficher la latence du bot',
  category: 'info',
  execute: i => ok(i, 'Pong', `**Passerelle :** \`${i.client.ws.ping} ms\`\n**Uptime :** \`${fmtDuration(i.client.uptime)}\``)
};

defs.botinfo = {
  name: 'botinfo',
  description: 'Afficher les informations du bot',
  category: 'info',
  execute: i => {
    const cfg = botconfig.get();
    const prefixCount = prefixTotal();
    return note(i, 'Informations du bot', [
      `**Nom :** ${i.client.user.tag}`,
      `**ID :** \`${i.client.user.id}\``,
      `**Serveurs :** ${i.client.guilds.cache.size}`,
      `**Commandes préfixe :** ${prefixCount}`,
      `**Commandes slash :** \`/mybot\``,
      `**Préfixe :** \`${cfg.prefix || '+'}\``,
      `**Uptime :** ${fmtDuration(i.client.uptime)}`,
      `**Latence :** \`${i.client.ws.ping} ms\``,
      `**discord.js :** \`v${version}\``
    ].join('\n'));
  }
};

defs.uptime = {
  name: 'uptime',
  description: 'Afficher depuis combien de temps le bot est en ligne',
  category: 'info',
  execute: i => ok(i, 'Uptime', `Le bot est en ligne depuis \`${fmtDuration(i.client.uptime)}\`.`)
};

defs.serverinfo = {
  name: 'serverinfo',
  description: 'Afficher les informations du serveur',
  category: 'info',
  execute: i => {
    const g = i.guild;
    const channels = g.channels.cache;
    return note(i, 'Informations du serveur', [
      `**Nom :** ${g.name}`,
      `**ID :** \`${g.id}\``,
      `**Propriétaire :** <@${g.ownerId}>`,
      `**Membres :** ${g.memberCount}`,
      `**Salons :** ${channels.size} (${channels.filter(c => c.isTextBased()).size} textuels, ${channels.filter(c => c.isVoiceBased()).size} vocaux)`,
      `**Rôles :** ${g.roles.cache.size}`,
      `**Émojis :** ${g.emojis.cache.size}`,
      `**Boosts :** ${g.premiumSubscriptionCount || 0} (niveau ${g.premiumTier})`,
      `**Créé le :** <t:${Math.floor(g.createdTimestamp / 1000)}:D> (<t:${Math.floor(g.createdTimestamp / 1000)}:R>)`
    ].join('\n'));
  }
};

// +vc : statistiques du serveur en container. L'emoji choisi est gardé pour ce serveur.
defs.vc = {
  name: 'vc',
  description: 'Statistiques du serveur : membres, en ligne, en vocal…',
  category: 'info',
  options: b => b.addStringOption(o => o.setName('emoji').setDescription('Emoji à côté du titre, gardé pour la suite (« off » pour l’enlever)')),
  execute: async i => {
    const { ContainerBuilder } = require('discord.js');
    const { td, V2 } = require('../ui');
    const store = require('../store');
    const g = i.guild;
    const pick = (i.options.getString('emoji') || '').trim();
    if (pick) store.set(g.id, 'vcEmoji', { value: /^off$/i.test(pick) ? '' : pick.slice(0, 80) });
    const emoji = store.peek(g.id, 'vcEmoji')?.value || '';
    const members = [...g.members.cache.values()];
    const voice = [...g.voiceStates.cache.values()].filter(v => v.channelId && !v.member?.user?.bot);
    const muted = voice.filter(v => v.mute || v.deaf).length;
    const stats = {
      Membres: g.memberCount,
      'En Ligne': members.filter(m => m.presence && m.presence.status !== 'offline').length,
      'En Vocal': voice.length,
      Actif: voice.filter(v => !v.mute && !v.deaf).length,
      'En Stream': voice.filter(v => v.streaming).length,
      Mute: muted,
    };
    const lines = Object.entries(stats).map(([k, v]) => `${k} : **${v}**`).join('\n');
    const { SectionBuilder, ThumbnailBuilder } = require('discord.js');
    const body = td(`## Statistiques de ${g.name.replace(/[*_~`|]/g, '')}${emoji ? ' ' + emoji : ''}\n${lines}`);
    const icon = g.iconURL?.({ size: 256, extension: 'png', forceStatic: false });
    const box = new ContainerBuilder().setAccentColor(0x8b7cff);
    // La photo du serveur à droite, s'il en a une.
    if (icon) box.addSectionComponents(new SectionBuilder().addTextDisplayComponents(body).setThumbnailAccessory(new ThumbnailBuilder().setURL(icon)));
    else box.addTextDisplayComponents(body);
    return i.reply({ components: [box], flags: V2, allowedMentions: { parse: [] } });
  }
};

defs.membercount = {
  name: 'membercount',
  description: 'Afficher le nombre de membres du serveur',
  category: 'info',
  execute: i => {
    const g = i.guild;
    const cached = g.members.cache;
    const bots = cached.filter(m => m.user.bot).size;
    const humans = cached.filter(m => !m.user.bot).size;
    return note(i, 'Nombre de membres', [
      `**Total :** ${g.memberCount}`,
      `**Humains (en cache) :** ${humans}`,
      `**Bots (en cache) :** ${bots}`
    ].join('\n'));
  }
};

defs.userinfo = {
  name: 'userinfo',
  description: 'Afficher les informations d\'un membre',
  category: 'info',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre à afficher (vous par défaut)')),
  execute: async i => {
    const user = i.options.getUser('membre') || i.user;
    const member = await i.guild.members.fetch(user.id).catch(() => null);
    const roles = member
      ? member.roles.cache.filter(r => r.id !== i.guild.id).sort((a, b) => b.position - a.position).map(r => `<@&${r.id}>`).slice(0, 15).join(', ') || 'Aucun'
      : '—';
    const lines = [
      `**Utilisateur :** ${user.tag} (<@${user.id}>)`,
      `**ID :** \`${user.id}\``,
      `**Compte créé :** <t:${Math.floor(user.createdTimestamp / 1000)}:D> (<t:${Math.floor(user.createdTimestamp / 1000)}:R>)`,
      `**Bot :** ${user.bot ? 'Oui' : 'Non'}`
    ];
    if (member) {
      lines.push(`**Pseudo serveur :** ${member.displayName}`);
      if (member.joinedTimestamp) lines.push(`**A rejoint :** <t:${Math.floor(member.joinedTimestamp / 1000)}:D> (<t:${Math.floor(member.joinedTimestamp / 1000)}:R>)`);
      lines.push(`**Rôles (${member.roles.cache.size - 1}) :** ${roles}`);
    }
    return note(i, 'Informations du membre', lines.join('\n'));
  }
};

defs.avatar = {
  name: 'avatar',
  description: 'Afficher l\'avatar d\'un membre',
  category: 'info',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre (vous par défaut)')),
  execute: i => {
    const user = i.options.getUser('membre') || i.user;
    const url = user.displayAvatarURL({ size: 1024, extension: 'png' });
    return respond(i, {
      title: `Avatar de ${user.username}`,
      body: `[Lien direct](${url})`,
      image: url,
      color: COLORS.blue,
      ephemeral: false
    });
  }
};

defs.banner = {
  name: 'banner',
  description: 'Afficher la bannière d\'un utilisateur',
  category: 'info',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Membre (vous par défaut)')),
  execute: async i => {
    const target = i.options.getUser('membre') || i.user;
    const user = await i.client.users.fetch(target.id, { force: true }).catch(() => null);
    const url = user?.bannerURL({ size: 1024 });
    if (!url) return fail(i, 'Cet utilisateur n\'a pas de bannière.');
    return respond(i, {
      title: `Bannière de ${user.username}`,
      body: `[Lien direct](${url})`,
      image: url,
      color: COLORS.blue,
      ephemeral: false
    });
  }
};

defs.roleinfo = {
  name: 'roleinfo',
  description: 'Afficher les informations d\'un rôle',
  category: 'info',
  options: b => b.addRoleOption(o => o.setName('role').setDescription('Rôle à afficher').setRequired(true)),
  execute: i => {
    const role = i.options.getRole('role');
    if (!role) return fail(i, 'Rôle introuvable.');
    return note(i, 'Informations du rôle', [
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
};

defs.channelinfo = {
  name: 'channelinfo',
  description: 'Afficher les informations d\'un salon',
  category: 'info',
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon à afficher (celui-ci par défaut)')),
  execute: i => {
    const ch = i.options.getChannel('salon') || i.channel;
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
    return note(i, 'Informations du salon', lines.join('\n'));
  }
};

defs.roles = {
  name: 'roles',
  description: 'Lister les rôles du serveur',
  category: 'info',
  execute: i => {
    const list = i.guild.roles.cache.sort((a, b) => b.position - a.position).map(r => `<@&${r.id}> · \`${r.id}\``).slice(0, 45);
    return note(i, `Rôles (${i.guild.roles.cache.size})`, list.join('\n') || 'Aucun rôle.');
  }
};

defs.emojis = {
  name: 'emojis',
  description: 'Lister les émojis personnalisés du serveur',
  category: 'info',
  execute: i => {
    const list = i.guild.emojis.cache.map(e => `${e} \`${e.name}\``).slice(0, 45);
    return note(i, `Émojis (${i.guild.emojis.cache.size})`, list.join(' · ') || 'Aucun émoji personnalisé.');
  }
};

defs.boosters = {
  name: 'boosters',
  description: 'Lister les boosters du serveur',
  category: 'info',
  execute: i => {
    const list = i.guild.members.cache.filter(m => m.premiumSince).sort((a, b) => a.premiumSinceTimestamp - b.premiumSinceTimestamp);
    const lines = list.first(40).map(m => `- <@${m.id}> depuis <t:${Math.floor(m.premiumSinceTimestamp / 1000)}:R>`);
    return note(i, 'Boosters du serveur', [
      `**Niveau :** ${i.guild.premiumTier} · **Boosts :** ${i.guild.premiumSubscriptionCount || 0}`,
      '',
      lines.join('\n') || '*Aucun booster actuellement.*'
    ].join('\n'));
  }
};

defs.inviteinfo = {
  name: 'inviteinfo',
  description: 'Afficher les informations d\'une invitation Discord',
  category: 'info',
  options: b => b.addStringOption(o => o.setName('code').setDescription('Code ou lien d\'invitation').setRequired(true).setMaxLength(200)),
  execute: async i => {
    const raw = i.options.getString('code').trim();
    const code = raw.replace(/^https?:\/\/(www\.)?(discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\//i, '').split(/[?#/]/)[0];
    if (!code) return fail(i, 'Code d\'invitation invalide.');
    let inv;
    try { inv = await i.client.fetchInvite(code); } catch { return fail(i, 'Invitation invalide ou expirée.'); }
    return note(i, 'Informations de l\'invitation', [
      `**Code :** \`${inv.code}\``,
      `**Serveur :** ${inv.guild?.name ?? 'Inconnu'}${inv.guild?.id ? ` (\`${inv.guild.id}\`)` : ''}`,
      `**Salon :** ${inv.channel ? `${inv.channel.name ?? inv.channel.id}` : 'Inconnu'}`,
      `**Créée par :** ${inv.inviter ? `${inv.inviter.tag}` : 'Inconnu'}`,
      `**Utilisations :** ${inv.uses ?? 0}${inv.maxUses ? `/${inv.maxUses}` : ''}`,
      `**Expire :** ${inv.expiresTimestamp ? `<t:${Math.floor(inv.expiresTimestamp / 1000)}:R>` : 'jamais'}`
    ].join('\n'));
  }
};

defs.support = {
  name: 'support',
  description: 'Afficher le serveur support du bot',
  category: 'info',
  execute: i => respond(i, {
    title: 'Support',
    body: 'Serveur support : https://discord.gg/qc66WNmGfx',
    color: COLORS.blue,
    ephemeral: false,
    footer: 'Glow Bots • Gestion'
  })
};

defs.botinvite = {
  name: 'botinvite',
  description: 'Obtenir le lien d\'invitation du bot',
  category: 'info',
  execute: i => {
    const url = `https://discord.com/oauth2/authorize?client_id=${i.client.user.id}&permissions=8&scope=bot+applications.commands`;
    return note(i, 'Inviter le bot', `[Cliquez ici pour inviter le bot](${url})\n\n\`${url}\``);
  }
};

defs.say = {
  name: 'say',
  description: 'Envoyer un message du bot dans un salon',
  category: 'utilitaires',
  perms: P.ManageMessages,
  options: b => b
    .addChannelOption(o => o.setName('salon').setDescription('Salon où envoyer le message (par défaut : le salon actuel)')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('message').setDescription('Message à envoyer').setRequired(true).setMaxLength(2000)),
  greedy: 'message',
  execute: async i => {
    if (!hasModAccess(i.member, i.user, i.guildId, [P.ManageMessages])) return fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
    const channel = i.options.getChannel('salon') || i.channel;
    if (!channel || typeof channel.send !== 'function' || (typeof channel.isTextBased === 'function' && !channel.isTextBased())) return fail(i, 'Salon textuel introuvable.');
    const content = (i.options.getString('message') || '').trim();
    if (!content) return fail(i, 'Utilisation : `say [#salon] <message>`');
    const sent = await channel.send({ content: content.slice(0, 2000), allowedMentions: { parse: [] } })
      .catch((e) => { fail(i, `Impossible d'envoyer le message : ${e.message}`); return null; });
    if (!sent) return;
    if (channel.id !== i.channel.id) return respond(i, { body: `Message envoyé dans <#${channel.id}>`, ephemeral: false });
  }
};

defs.graphique = { name: 'graphique', description: 'Graphique des commandes utilisées sur le serveur', category: 'info',
  options: b => b.addIntegerOption(o => o.setName('jours').setDescription('Nombre de jours (3 à 30)').setMinValue(3).setMaxValue(30)),
  execute: i => require('../cmdstats').graphique(i) };

module.exports = defs;
