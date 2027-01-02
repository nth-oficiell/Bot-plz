const { ChannelType } = require('discord.js');
const { P, fail, respond, isBotOwner, isBotBuyer, botconfig } = require('../slash-core');
const perms = require('../permissions');

const prefix = (i) => require('../owner').guildPrefix(i?.guildId || i?.guild?.id);
const say = (i, body) => respond(i, { body, ephemeral: false });
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const canManage = i => isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || i.user.id === i.guild.ownerId
  || !!i.member?.permissions?.has(P.Administrator) || perms.memberLevel(i.guild, i.member, i.user.id) >= perms.MAX_LEVEL;
// « -absence » : la commande d'un autre bot. Répond et renvoie true si c'en était une.
const other = (i, raw, what) => {
  const r = perms.elsewhere({ client: i.client, guild: i.guild, userId: i.user.id, prefix: prefix(i), raw, ...what });
  return r && (r.ok ? say(i, r.text) : fail(i, r.text));
};
const levelName = n => (n === 0 ? 'Public' : n === 12 ? 'Gestions' : n === 13 ? 'Perm Admin' : `Perm${n}`);
const cleanCmd = raw => String(raw || '').trim().toLowerCase().replace(/^[^a-z0-9]+/, '');
const choices = (...names) => names.map(n => ({ name: n, value: n }));

const defs = {};
const base = { category: 'permission', perms: P.Administrator };

// Liste des rôles par permission
defs.perm = {
  ...base,
  name: 'perm',
  perms: undefined,
  description: 'Afficher la liste des rôles par permission',
  execute: i => i.reply(perms.renderPerm(i.guild, prefix(i)))
};

// permmode [discord/setup] : permissions Discord ou permissions setup
const modeLabel = m => (m === 'setup' ? 'permissions setup' : 'permissions Discord');
defs.permmode = {
  ...base,
  name: 'permmode',
  description: 'Choisir si les commandes utilisent les permissions Discord ou setup',
  options: b => b.addStringOption(o => o.setName('mode').setDescription('discord ou setup (vide : mode actuel)').addChoices(...choices('discord', 'setup'))),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const arg = String(i.options.getString('mode') || '').trim().toLowerCase();
    const cur = perms.modeOf(i.guildId);
    if (!arg) {
      return respond(i, {
        title: 'Mode des permissions',
        body: `Mode actuel : **${modeLabel(cur)}**\n\n- \`${prefix(i)}permmode discord\` : les permissions Discord décident (les niveaux setup définis avec \`${prefix(i)}change\` restent appliqués aux commandes concernées).\n- \`${prefix(i)}permmode setup\` : seules les permissions setup comptent ; les permissions Discord (Administrateur, Gérer les rôles…) ne donnent plus accès aux commandes. Une commande sans niveau demande au moins Perm 1 (sauf les commandes publiques).\n\n-# Utilisation : ${prefix(i)}permmode <discord/setup>`,
        ephemeral: false
      });
    }
    if (!['discord', 'setup'].includes(arg)) return fail(i, `Mode invalide : utilise \`discord\` ou \`setup\`.`);
    perms.state(i.guildId).mode = arg;
    perms.save();
    return say(i, `Mode des permissions : **${modeLabel(arg)}**${arg === 'setup' ? ' — les permissions Discord (y compris Administrateur et Gérer les rôles) ne contournent plus les permissions setup.' : ' — les commandes sans niveau setup utilisent les permissions Discord.'}`);
  }
};

defs.helpall = {
  ...base,
  name: 'helpall',
  perms: undefined,
  description: 'Afficher les commandes accessibles par niveau de permission',
  execute: i => i.reply(perms.renderHelpAll(i.guild, i.user.id, '0', 0, prefix(i)))
};

// block <commande/all> [salon]  (relancer la même commande débloque)
defs.block = {
  ...base,
  name: 'block',
  description: 'Bloquer une commande (ou toutes) dans un salon ; relancer pour débloquer',
  options: b => b
    .addStringOption(o => o.setName('commande').setDescription('Nom de la commande, all, ou list pour voir les blocages').setRequired(true))
    .addChannelOption(o => o.setName('salon').setDescription('Salon concerné (par défaut : le salon actuel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const cmd = cleanCmd(i.options.getString('commande'));
    const channel = i.options.getChannel('salon') || i.channel;

    if (cmd === 'list') {
      const lines = [];
      if (st.blocked.length) lines.push(`**Toutes les commandes :** ${st.blocked.map(id => `<#${id}>`).join(' ')}`);
      for (const [c, ids] of Object.entries(st.blockedCmds)) if (ids.length) lines.push(`**${prefix(i)}${c} :** ${ids.map(id => `<#${id}>`).join(' ')}`);
      return respond(i, { title: 'Commandes bloquées', body: lines.length ? lines.join('\n') : '*Aucun blocage.*', ephemeral: false });
    }

    if (cmd === 'all') {
      if (st.blocked.includes(channel.id)) {
        st.blocked = st.blocked.filter(id => id !== channel.id);
        perms.save();
        return say(i, `Les commandes du bot sont à nouveau autorisées dans <#${channel.id}>`);
      }
      st.blocked.push(channel.id);
      perms.save();
      return say(i, `Toutes les commandes du bot sont maintenant bloquées dans <#${channel.id}>`);
    }

    if (!perms.isKnownCommand(cmd)) return fail(i, `Commande inconnue : \`${cmd}\``);
    const list = st.blockedCmds[cmd] || [];
    if (list.includes(channel.id)) {
      st.blockedCmds[cmd] = list.filter(id => id !== channel.id);
      if (!st.blockedCmds[cmd].length) delete st.blockedCmds[cmd];
      perms.save();
      return say(i, `La commande \`${prefix(i)}${cmd}\` est à nouveau autorisée dans <#${channel.id}>`);
    }
    st.blockedCmds[cmd] = [...list, channel.id];
    perms.save();
    return say(i, `La commande \`${prefix(i)}${cmd}\` est maintenant bloquée dans <#${channel.id}>`);
  }
};

// public <on/off/allow/deny/reset/list> [salon]
defs.public = {
  ...base,
  name: 'public',
  description: 'Gérer les commandes publiques (global ou par salon)',
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('on, off, allow, deny, reset ou list').setRequired(true).addChoices(...choices('on', 'off', 'allow', 'deny', 'reset', 'list')))
    .addChannelOption(o => o.setName('salon').setDescription('Salon concerné (par défaut : le salon actuel)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const action = i.options.getString('action');
    const channel = i.options.getChannel('salon') || i.channel;
    if (action === 'on' || action === 'off') {
      st.public.enabled = action === 'on';
      perms.save();
      return say(i, `Les commandes publiques sont maintenant **${action === 'on' ? 'activées' : 'désactivées'}** pour tout le serveur`);
    }
    if (action === 'allow' || action === 'deny') {
      st.public.channels[channel.id] = action === 'allow';
      perms.save();
      return say(i, `Les commandes publiques sont **${action === 'allow' ? 'autorisées' : 'refusées'}** dans <#${channel.id}>`);
    }
    if (action === 'reset') {
      delete st.public.channels[channel.id];
      perms.save();
      return say(i, `<#${channel.id}> est resynchronisé avec l'état global des commandes publiques (**${st.public.enabled ? 'activées' : 'désactivées'}**)`);
    }
    const lines = Object.entries(st.public.channels).map(([id, v]) => `- <#${id}> : ${v ? 'autorisées' : 'refusées'}`);
    return respond(i, {
      title: 'Commandes publiques',
      body: `**État global :** ${st.public.enabled ? 'activées' : 'désactivées'}\n${lines.length ? lines.join('\n') : '*Aucun salon configuré.*'}`,
      ephemeral: false
    });
  }
};

// setperm <permission> <@userID/rôle>
defs.setperm = {
  ...base,
  name: 'setperm',
  description: 'Donner un niveau de permission à un rôle ou un membre',
  options: b => b
    .addStringOption(o => o.setName('permission').setDescription('Niveau (1 à 11, perm1 à perm11, gestion ou admin)').setRequired(true))
    .addStringOption(o => o.setName('cible').setDescription('@membre ou @rôle (ou IDs séparés par des virgules)').setRequired(true)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    let word = i.options.getString('permission'), cible = i.options.getString('cible');
    if (/^perm$/i.test(word) && /^\d{1,2}\s/.test(cible)) { const n = cible.match(/^\d+/)[0]; word += n; cible = cible.slice(n.length).trim(); } // « perm 1 @role »
    const level = perms.parseLevel(word);
    if (!level) return fail(i, 'Niveau invalide : utilise un nombre de 1 à 11 (ex: `3` ou `perm3`), `gestion` ou `admin`.');
    const targets = perms.parseTargets(i.guild, cible);
    if (!targets.length) return fail(i, 'Mentionne au moins un rôle ou un membre (ou donne un ID).');
    const st = perms.state(i.guildId);
    const list = st.grants[level] || [];
    for (const t of targets) if (!list.includes(t.id)) list.push(t.id);
    st.grants[level] = list;
    perms.save();
    return say(i, `${targets.map(perms.mention).join(', ')} ${targets.length > 1 ? 'ont maintenant' : 'a maintenant'} accès à la **${levelName(level)}**`);
  }
};

// delperm <permission> <@userID/rôle/all>
defs.delperm = {
  ...base,
  name: 'delperm',
  description: 'Retirer un niveau de permission à un rôle, un membre ou tous',
  options: b => b
    .addStringOption(o => o.setName('permission').setDescription('Niveau (public, 1 à 11, gestion ou admin)').setRequired(true))
    .addStringOption(o => o.setName('cible').setDescription('@membre, @rôle, IDs ou all').setRequired(true)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const level = perms.parseLevel(i.options.getString('permission'));
    if (level === null) return fail(i, 'Niveau invalide : utilise public, un nombre de 1 à 11, `gestion` ou `admin`.');
    const st = perms.state(i.guildId);
    const raw = i.options.getString('cible').trim();
    if (raw.toLowerCase() === 'all') {
      delete st.grants[level];
      perms.save();
      return say(i, `Tous les accès à la **${levelName(level)}** ont été supprimés`);
    }
    const targets = perms.parseTargets(i.guild, raw);
    if (!targets.length) return fail(i, 'Mentionne un rôle ou un membre (ou donne un ID, ou `all`).');
    const list = st.grants[level] || [];
    const removed = targets.filter(t => list.includes(t.id));
    if (!removed.length) return fail(i, `Cette cible n'a pas accès à la **${levelName(level)}**.`);
    st.grants[level] = list.filter(id => !removed.some(t => t.id === id));
    perms.save();
    return say(i, `${removed.map(perms.mention).join(', ')} n'a plus accès à la **${levelName(level)}**`);
  }
};

// change <commande/all> <niveau/@user/@role> [cible]
defs.change = {
  ...base,
  name: 'change',
  description: "Gérer les permissions des commandes (individuel ou transfert total)",
  options: b => b
    .addStringOption(o => o.setName('commande').setDescription('Nom de la commande ou all').setRequired(true))
    .addStringOption(o => o.setName('niveau').setDescription('Niveau (public, 1-11, gestion, admin) ou @membre / @rôle').setRequired(true))
    .addStringOption(o => o.setName('cible').setDescription('Avec all : niveau de destination')),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const cmd = cleanCmd(i.options.getString('commande'));
    let arg = i.options.getString('niveau').trim(), dest = i.options.getString('cible');
    if (/^perm$/i.test(arg) && /^\d{1,2}\b/.test(dest || '')) { const n = dest.match(/^\d+/)[0]; arg += n; dest = dest.slice(n.length).trim(); } // « perm 1 »
    const away = other(i, i.options.getString('commande'), { level: perms.parseLevel(arg), ids: perms.parseTargets(i.guild, `${arg} ${dest || ''}`).map(t => t.id) });
    if (away) return away;

    if (cmd === 'all') {
      const from = perms.parseLevel(arg);
      const to = perms.parseLevel(dest);
      if (from === null || to === null) return fail(i, `Utilisation : \`${prefix(i)}change all <niveau> <niveau de destination>\``);
      let n = 0;
      for (const [c, lvl] of Object.entries(st.levels)) {
        if (lvl === from) { st.levels[c] = to; n++; }
      }
      perms.save();
      return say(i, `**${n}** commande(s) transférée(s) de la **${levelName(from)}** vers la **${levelName(to)}**`);
    }

    if (!perms.isKnownCommand(cmd)) return fail(i, `Commande inconnue : \`${cmd}\``);
    const level = perms.parseLevel(arg);
    if (level !== null) {
      st.levels[cmd] = level;
      perms.save();
      return say(i, `La commande \`${prefix(i)}${cmd}\` est maintenant accessible à partir de la **${levelName(level)}**`);
    }
    const targets = perms.parseTargets(i.guild, arg);
    if (!targets.length) return fail(i, 'Donne un niveau (public, 1 à 11, gestion, admin) ou mentionne un rôle / un membre.');
    const list = st.specific[cmd] || [];
    for (const t of targets) if (!list.includes(t.id)) list.push(t.id);
    st.specific[cmd] = list;
    perms.save();
    return say(i, `${targets.map(perms.mention).join(', ')} peut maintenant utiliser \`${prefix(i)}${cmd}\``);
  }
};

// unchange <commande/all> <niveau/@user/@role>
defs.unchange = {
  ...base,
  name: 'unchange',
  description: "Retirer l'accessibilité d'une commande (niveau ou accès spécifique)",
  options: b => b
    .addStringOption(o => o.setName('commande').setDescription('Nom de la commande ou all').setRequired(true))
    .addStringOption(o => o.setName('niveau').setDescription('Niveau (public, 1-11, gestion, admin) ou @membre / @rôle').setRequired(true)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const cmd = cleanCmd(i.options.getString('commande'));
    const arg = i.options.getString('niveau').trim();
    const level = perms.parseLevel(arg);
    const away = other(i, i.options.getString('commande'), { level, ids: perms.parseTargets(i.guild, arg).map(t => t.id), remove: true });
    if (away) return away;

    if (cmd === 'all') {
      if (level !== null) {
        let n = 0;
        for (const [c, lvl] of Object.entries(st.levels)) if (lvl === level) { delete st.levels[c]; n++; }
        perms.save();
        return say(i, `**${n}** commande(s) de la **${levelName(level)}** remises par défaut`);
      }
      const targets = perms.parseTargets(i.guild, arg);
      if (!targets.length) return fail(i, 'Donne un niveau ou mentionne un rôle / un membre.');
      for (const c of Object.keys(st.specific)) st.specific[c] = st.specific[c].filter(id => !targets.some(t => t.id === id));
      perms.save();
      return say(i, `Les accès spécifiques de ${targets.map(perms.mention).join(', ')} ont été retirés`);
    }

    if (!perms.isKnownCommand(cmd)) return fail(i, `Commande inconnue : \`${cmd}\``);
    if (level !== null) {
      if (st.levels[cmd] !== level) return fail(i, `\`${prefix(i)}${cmd}\` n'est pas réglée sur la **${levelName(level)}**.`);
      delete st.levels[cmd];
      perms.save();
      return say(i, `La commande \`${prefix(i)}${cmd}\` est remise par défaut`);
    }
    const targets = perms.parseTargets(i.guild, arg);
    const list = st.specific[cmd] || [];
    const removed = targets.filter(t => list.includes(t.id));
    if (!removed.length) return fail(i, "Cette cible n'a pas d'accès spécifique à cette commande.");
    st.specific[cmd] = list.filter(id => !removed.some(t => t.id === id));
    perms.save();
    return say(i, `${removed.map(perms.mention).join(', ')} ne peut plus utiliser \`${prefix(i)}${cmd}\` par accès spécifique`);
  }
};

// setcmd <commande/all> <niveau>
defs.setcmd = {
  ...base,
  name: 'setcmd',
  description: "Définir le niveau de permission d'une commande (ou de toutes)",
  options: b => b
    .addStringOption(o => o.setName('commande').setDescription('Nom de la commande ou all').setRequired(true))
    .addStringOption(o => o.setName('niveau').setDescription('Niveau (public, 1 à 11, perm1 à perm11, gestion ou admin)').setRequired(true)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const cmd = cleanCmd(i.options.getString('commande'));
    const level = perms.parseLevel(i.options.getString('niveau'));
    if (!cmd || level === null) return fail(i, `Utilisation : \`${prefix(i)}setcmd <commande/all> <niveau>\` (niveau : public, 1 à 11, perm1 à perm11, gestion ou admin)`);
    const away = other(i, i.options.getString('commande'), { level });
    if (away) return away;

    if (cmd === 'all') {
      const targets = perms.commandNames().filter(c => !perms.EXEMPT.has(c));
      for (const c of targets) st.levels[c] = level;
      perms.save();
      return say(i, `**${targets.length}** commande(s) sont maintenant accessibles à partir de la **${levelName(level)}**`);
    }

    if (!perms.isKnownCommand(cmd)) return fail(i, `Commande inconnue : \`${cmd}\``);
    st.levels[cmd] = level;
    perms.save();
    return say(i, `La commande \`${prefix(i)}${cmd}\` est maintenant accessible à partir de la **${levelName(level)}**`);
  }
};

// permbots : le panneau des permissions des autres bots (Sanction, Giveaway…)
defs.permbots = {
  ...base,
  name: 'permbots',
  description: 'Choisir quelle perm donne accès aux commandes de tes autres bots',
  execute: i => {
    if (!canManage(i)) return deny(i);
    const others = globalThis.__glowPermBots;
    if (!others) return fail(i, 'Indisponible pour le moment : le manager doit être redémarré.');
    return i.reply(perms.renderOthers(others.home(i.client, i.guild, i.user.id)));
  }
};

// resetperm <permission/public/all/role/command/specific/@user/@role>
defs.resetperm = {
  ...base,
  name: 'resetperm',
  description: 'Supprimer une permission (rôles, membres, commandes) ou les accès d\'une cible',
  options: b => b.addStringOption(o => o.setName('cible').setDescription('permission, public, all, role, command, specific, @membre ou @rôle').setRequired(true)),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const raw = i.options.getString('cible').trim();
    const word = raw.toLowerCase();
    // Les règles posées sur les autres bots suivent.
    const also = (what, ids) => { const n = globalThis.__glowPermBots?.reset({ client: i.client, guild: i.guild, userId: i.user.id, what, ids }) || 0; return n ? `\nEt sur tes autres bots : **${n}** commande${n > 1 ? 's' : ''}` : ''; };

    if (word === 'all') {
      st.grants = {}; st.levels = {}; st.specific = {}; st.public = { enabled: false, channels: {}, defaultOff: true };
      perms.save();
      return say(i, `Toutes les permissions du serveur ont été réinitialisées${also('all')}`);
    }
    if (word === 'public') {
      st.public = { enabled: false, channels: {}, defaultOff: true };
      perms.save();
      return say(i, `Les commandes publiques sont revenues au réglage de départ : désactivées partout.\n-# \`${prefix(i)}public on\` les active`);
    }
    if (word === 'role') {
      for (const n of Object.keys(st.grants)) st.grants[n] = st.grants[n].filter(id => !i.guild.roles.cache.has(id));
      perms.save();
      return say(i, 'Tous les rôles ont été retirés des niveaux de permission');
    }
    if (word === 'command') {
      st.levels = {};
      perms.save();
      return say(i, `Tous les niveaux de commandes ont été réinitialisés${also('command')}`);
    }
    if (word === 'specific') {
      st.specific = {};
      perms.save();
      return say(i, `Tous les accès spécifiques aux commandes ont été supprimés${also('specific')}`);
    }
    const level = perms.parseLevel(raw);
    if (level !== null && level >= 1) {
      delete st.grants[level];
      perms.save();
      return say(i, `La **${levelName(level)}** a été réinitialisée`);
    }
    const targets = perms.parseTargets(i.guild, raw);
    if (!targets.length) return fail(i, 'Cible invalide : permission, public, all, role, command, specific, @membre ou @rôle.');
    for (const n of Object.keys(st.grants)) st.grants[n] = st.grants[n].filter(id => !targets.some(t => t.id === id));
    for (const c of Object.keys(st.specific)) st.specific[c] = st.specific[c].filter(id => !targets.some(t => t.id === id));
    perms.save();
    return say(i, `Tous les accès de ${targets.map(perms.mention).join(', ')} ont été supprimés${also('ids', targets.map(t => t.id))}`);
  }
};

// noperm <set/off/default> [message]
defs.noperm = {
  ...base,
  name: 'noperm',
  description: 'Configurer le message (ou le délai) quand un membre n\'a pas la permission',
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('set, off ou default').setRequired(true).addChoices(...choices('set', 'off', 'default')))
    .addStringOption(o => o.setName('message').setDescription('Message ({user} et {command} disponibles) ou délai en secondes (ex: 5s)')),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const st = perms.state(i.guildId);
    const action = i.options.getString('action');
    const value = (i.options.getString('message') || '').trim();
    if (action === 'off') {
      st.noperm.mode = 'off';
      perms.save();
      return say(i, "Le bot ne répond plus quand un membre n'a pas la permission");
    }
    if (action === 'default') {
      st.noperm = { mode: 'default', message: '', delay: 0 };
      perms.save();
      return say(i, 'Le message par défaut est rétabli');
    }
    if (!value) return fail(i, `Utilisation : \`${prefix(i)}noperm set <message>\` ou \`${prefix(i)}noperm set 5s\` pour supprimer la réponse après un délai.`);
    const delay = value.match(/^(\d{1,3})\s*s?$/);
    if (delay) {
      st.noperm.delay = Math.min(Number(delay[1]), 120);
      perms.save();
      return say(i, `Le message sera supprimé après **${st.noperm.delay}** secondes`);
    }
    st.noperm.mode = 'set';
    st.noperm.message = value.slice(0, 300);
    perms.save();
    return say(i, `Message défini : ${st.noperm.message}`);
  }
};

// configperm <create/delete/load/list/view> [nom]
defs.configperm = {
  ...base,
  name: 'configperm',
  description: 'Sauvegarder, charger, supprimer ou lister les configurations de permissions',
  options: b => b
    .addStringOption(o => o.setName('action').setDescription('create, delete, load, list ou view').setRequired(true).addChoices(...choices('create', 'delete', 'load', 'list', 'view')))
    .addStringOption(o => o.setName('nom').setDescription('Nom de la sauvegarde')),
  execute: i => {
    if (!canManage(i)) return deny(i);
    const action = i.options.getString('action');
    const name = (i.options.getString('nom') || '').trim().toLowerCase().slice(0, 32);
    const all = perms.configs(i.guildId);
    if (action === 'list') {
      const names = Object.keys(all);
      return respond(i, { title: 'Sauvegardes de permissions', body: names.length ? names.map(n => `- \`${n}\``).join('\n') : '*Aucune sauvegarde.*', ephemeral: false });
    }
    if (!name) return fail(i, `Utilisation : \`${prefix(i)}configperm ${action} <nom>\``);
    const store = require('../slash-core').store;
    if (action === 'create') {
      if (!all[name] && Object.keys(all).length >= 10) return fail(i, 'Limite de 10 sauvegardes atteinte : supprime-en une avant.');
      all[name] = perms.snapshot(i.guildId);
      store.save();
      return say(i, `Configuration **${name}** sauvegardée`);
    }
    if (!all[name]) return fail(i, `Aucune sauvegarde nommée \`${name}\`.`);
    if (action === 'delete') {
      delete all[name];
      store.save();
      return say(i, `Configuration **${name}** supprimée`);
    }
    if (action === 'load') {
      perms.applySnapshot(i.guildId, all[name]);
      return say(i, `Configuration **${name}** chargée`);
    }
    const snap = all[name];
    const levels = Object.entries(snap.grants || {}).map(([n, ids]) => `${levelName(Number(n))} : ${ids.length} accès`).join('\n') || 'Aucun niveau attribué';
    return respond(i, {
      title: `Configuration ${name}`,
      body: `${levels}\n**Commandes avec niveau :** ${Object.keys(snap.levels || {}).length}\n**Commandes avec accès spécifiques :** ${Object.keys(snap.specific || {}).length}\n**Commandes publiques :** ${snap.public?.defaultOff && snap.public.enabled !== false ? 'activées' : 'désactivées'}`,
      ephemeral: false
    });
  }
};

module.exports = defs;
