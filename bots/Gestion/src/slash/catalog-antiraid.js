const {
  P, store, ok, fail, respond, hasPerm, isBotOwner, isBotBuyer, botconfig
} = require('../slash-core');
const antiraid = require('../antiraid');
const ensemble = require('../ensemble');

const panelAllowed = i => isBotOwner(i.user) || isBotBuyer(i.user) || require('../permctx').isBypass() || !!i.member?.permissions?.has(P.Administrator);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");
const prefix = (i) => require('../owner').guildPrefix(i?.guildId || i?.guild?.id);
const ONOFF = [{ name: 'Activer', value: 'on' }, { name: 'Désactiver', value: 'off' }];
const word = v => (v ? 'activé' : 'désactivé');

const defs = {};

function simpleToggle(name, label, keys) {
  defs[name] = {
    name,
    description: `Activer ou désactiver ${label}`,
    category: 'protection',
    perms: P.Administrator,
    options: b => b.addStringOption(o => o.setName('etat').setDescription('on ou off').setRequired(true).addChoices(...ONOFF)),
    execute: i => {
      if (!panelAllowed(i)) return deny(i);
      const value = i.options.getString('etat') === 'on';
      antiraid.setFlags(i.guildId, keys, value);
      return respond(i, { body: `**${label[0].toUpperCase()}${label.slice(1)}** est maintenant **${word(value)}**`, ephemeral: false });
    }
  };
}

simpleToggle('antiadmin', "l'anti admin", ['antiadmin']);
simpleToggle('antiban', "l'anti ban", ['antiban']);
simpleToggle('antibot', "l'anti bot", ['antibot']);
simpleToggle('antidown', "l'anti down", ['antidown']);
simpleToggle('antieveryone', "l'anti everyone", ['antieveryone']);
simpleToggle('antiupdate', "l'anti update du serveur", ['antiupdate']);
simpleToggle('antiwebhook', "l'anti webhook", ['antiwebhook']);

function groupToggle(name, label, prefixKey) {
  const keys = { create: `${prefixKey}create`, delete: `${prefixKey}delete`, update: `${prefixKey}update` };
  const state = sc => sc.addStringOption(o => o.setName('etat').setDescription('on ou off').setRequired(true).addChoices(...ONOFF));
  defs[name] = {
    name,
    description: `Configurer l'${label} (on, off, create, delete, update)`,
    category: 'protection',
    perms: P.Administrator,
    options: b => b
      .addSubcommand(sc => sc.setName('on').setDescription(`Activer tout l'${label}`))
      .addSubcommand(sc => sc.setName('off').setDescription(`Désactiver tout l'${label}`))
      .addSubcommand(sc => state(sc.setName('create').setDescription(`${label} : création`)))
      .addSubcommand(sc => state(sc.setName('delete').setDescription(`${label} : suppression`)))
      .addSubcommand(sc => state(sc.setName('update').setDescription(`${label} : modification`))),
    execute: (i, client, sub) => {
      if (!panelAllowed(i)) return deny(i);
      const s = sub || i.options.getSubcommand();
      if (s === 'on' || s === 'off') {
        antiraid.setFlags(i.guildId, Object.values(keys), s === 'on');
        return respond(i, { body: `**L'${label}** est maintenant **${word(s === 'on')}**`, ephemeral: false });
      }
      const value = i.options.getString('etat') === 'on';
      antiraid.setFlag(i.guildId, keys[s], value);
      return respond(i, { body: `**L'${label} ${s}** est maintenant **${word(value)}**`, ephemeral: false });
    }
  };
}

groupToggle('antichannel', 'antichannel', 'antichannel');
groupToggle('antirole', 'antirole', 'antirole');

// Rapport de sécurité : ce qui est protégé, ce qui ne l'est pas, et les rôles dangereux.
defs.securite = {
  name: 'securite',
  description: 'Rapport de sécurité du serveur',
  category: 'protection',
  perms: P.Administrator,
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    const g = i.guild;
    const flags = ['antiadmin', 'antiban', 'antibot', 'antieveryone', 'antiwebhook', 'antiupdate', 'antichanneldelete', 'antiroledelete'];
    const on = flags.filter(f => antiraid.isOn(g.id, f));
    const off = flags.filter(f => !antiraid.isOn(g.id, f));
    const am = { ...require('../automod').DEFAULTS, ...(require('../store').peek(g.id, 'automod') || {}) };
    const risky = g.roles.cache.filter(r => r.id !== g.id && !r.managed && r.permissions.has(P.Administrator));
    const everyone = g.roles.everyone.permissions;
    const warns = [];
    if (everyone.has(P.Administrator)) warns.push('⛔ @everyone a la permission **Administrateur** !');
    if (everyone.has(P.MentionEveryone)) warns.push('🟠 Tout le monde peut mentionner @everyone.');
    if (everyone.has(P.ManageWebhooks)) warns.push('🟠 Tout le monde peut créer des webhooks.');
    if (g.verificationLevel < 2) warns.push('⚠️ Niveau de vérification bas : passe-le au moins à « Moyen ».');
    if (g.mfaLevel === 0) warns.push('⚠️ La double authentification n’est pas exigée pour les modérateurs.');
    if (risky.size > 3) warns.push(`⚠️ ${risky.size} rôles ont la permission Administrateur.`);
    const score = Math.max(0, Math.round(100 * on.length / flags.length) - warns.length * 8 + (am.antiscam ? 5 : 0));
    const body = [
      `**Note : ${Math.min(100, score)}/100**`,
      '',
      `**Protections actives :** ${on.length ? on.map(f => `\`${f}\``).join(' ') : 'aucune'}`,
      `**À activer :** ${off.length ? off.map(f => `\`${f}\``).join(' ') : 'rien, tout est actif'}`,
      `**Antiscam :** ${am.antiscam ? 'actif' : 'désactivé'} · **Antilink :** ${antiraid.antilinkMode(g.id)}`,
      '',
      warns.length ? warns.join('\n') : '✅ Aucun réglage dangereux trouvé.',
    ].join('\n');
    return respond(i, { title: 'Rapport de sécurité', body, ephemeral: true });
  }
};

defs.antiscam = {
  name: 'antiscam',
  description: "Bloquer les liens d'arnaque (faux Nitro, faux Steam), activé de base",
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('Activer ou désactiver').setRequired(true).addChoices(...ONOFF)),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const on = i.options.getString('etat') === 'on';
    const store = require('../store');
    const automod = require('../automod');
    store.set(i.guildId, automod.KEY, { ...automod.DEFAULTS, ...(store.peek(i.guildId, automod.KEY) || {}), antiscam: on });
    return respond(i, { body: `**L'Antiscam** est maintenant **${word(on)}**`, ephemeral: false });
  }
};

defs.antilink = {
  name: 'antilink',
  description: "Configurer l'antilink (all, invite, off)",
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('mode').setDescription('Mode de détection').setRequired(true).addChoices(
    { name: 'Tous les liens', value: 'all' },
    { name: 'Invitations de serveurs', value: 'invite' },
    { name: 'Désactivé', value: 'off' }
  )),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const mode = i.options.getString('mode');
    antiraid.setAntilink(i.guildId, mode);
    const text = {
      all: "**L'Antilink** détecte maintenant **tous les liens**",
      invite: "**L'Antilink** détecte maintenant **les invitations de serveurs**",
      off: "**L'Antilink** est maintenant **désactivé**"
    }[mode];
    return respond(i, { body: text, ephemeral: false });
  }
};

defs.secur = {
  name: 'secur',
  description: 'Afficher le panel des sécurités ou tout activer / désactiver',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('on ou off (vide = afficher le panel)').addChoices(...ONOFF)),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const etat = i.options.getString('etat');
    if (etat) antiraid.setAll(i.guildId, etat === 'on');
    return i.reply(antiraid.renderSecur(i.guild, i.user.id, prefix(i)));
  }
};

defs.punition = {
  name: 'punition',
  description: "Configurer la punition de l'antiraid (derank, kick, ban)",
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('type').setDescription('Punition (vide = afficher le panel)').addChoices(
    { name: 'Derank', value: 'derank' }, { name: 'Kick', value: 'kick' }, { name: 'Ban', value: 'ban' }
  )),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const type = i.options.getString('type');
    if (type) {
      const s = antiraid.settings(i.guildId);
      s.punition = type;
      store.save();
    }
    return i.reply(antiraid.renderPunition(i.guild, i.user.id));
  }
};

defs.server = {
  name: 'server',
  description: 'Verrouiller ou déverrouiller le serveur (les nouveaux membres sont expulsés)',
  category: 'protection',
  perms: P.Administrator,
  options: b => b
    .addSubcommand(sc => sc.setName('lock').setDescription('Verrouiller le serveur'))
    .addSubcommand(sc => sc.setName('unlock').setDescription('Déverrouiller le serveur')),
  execute: (i, client, sub) => {
    if (!panelAllowed(i)) return deny(i);
    const s = antiraid.settings(i.guildId);
    const lock = (sub || i.options.getSubcommand()) === 'lock';
    if (lock && s.locked) return respond(i, { body: '**Le serveur est déjà verrouillé**', ephemeral: false });
    if (!lock && !s.locked) return respond(i, { body: "**Le serveur n'est pas verrouillé**", ephemeral: false });
    s.locked = lock;
    store.save();
    return respond(i, { body: `Le serveur est maintenant **${lock ? 'verrouillé' : 'déverrouillé'}**`, ephemeral: false });
  }
};

defs.bypass = {
  name: 'bypass',
  description: "Gérer la whitelist de l'antiraid (membres ignorés par les protections)",
  category: 'protection',
  perms: P.Administrator,
  options: b => b
    .addSubcommand(sc => sc.setName('add').setDescription('Ajouter un membre à la whitelist')
      .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true)))
    .addSubcommand(sc => sc.setName('remove').setDescription('Retirer un membre de la whitelist')
      .addUserOption(o => o.setName('membre').setDescription('Membre').setRequired(true)))
    .addSubcommand(sc => sc.setName('list').setDescription('Afficher la whitelist')),
  execute: (i, client, sub) => {
    if (!panelAllowed(i)) return deny(i);
    const s = antiraid.settings(i.guildId);
    const list = Array.isArray(s.whitelist) ? s.whitelist.slice() : [];
    const action = sub || i.options.getSubcommand();
    if (action === 'list') {
      return respond(i, { title: 'Whitelist antiraid', body: list.length ? list.map(id => `- <@${id}> (\`${id}\`)`).join('\n') : '*Aucun membre dans la whitelist.*\nLe propriétaire du serveur et du bot sont toujours ignorés.', ephemeral: false });
    }
    const user = i.options.getUser('membre');
    if (!user) return fail(i, 'Membre introuvable.');
    if (action === 'add') {
      if (list.includes(user.id)) return fail(i, 'Ce membre est déjà dans la whitelist.');
      list.push(user.id);
    } else {
      if (!list.includes(user.id)) return fail(i, "Ce membre n'est pas dans la whitelist.");
      list.splice(list.indexOf(user.id), 1);
    }
    s.whitelist = list;
    store.save();
    return respond(i, { body: `${user} a été ${action === 'add' ? 'ajouté à' : 'retiré de'} la whitelist`, ephemeral: false });
  }
};

defs.agecompte = {
  name: 'agecompte',
  description: 'Expulser les comptes Discord trop récents à leur arrivée',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addIntegerOption(o => o.setName('jours').setDescription('Âge minimum en jours (0 pour désactiver)').setRequired(true).setMinValue(0).setMaxValue(365)),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const n = Math.min(i.options.getInteger('jours') || 0, 365);
    antiraid.settings(i.guildId).minAge = n;
    store.save();
    return respond(i, { body: n ? `Les comptes de moins de **${n} jour${n > 1 ? 's' : ''}** seront expulsés à leur arrivée (avec un MP pour expliquer).` : 'L’âge minimum du compte est **désactivé**.', ephemeral: false });
  }
};

// Lockdown : plus personne (sauf le staff) ne peut écrire. Les permissions d'avant sont gardées pour tout remettre.
defs.lockdown = {
  name: 'lockdown',
  description: 'Bloquer ou rouvrir tous les salons écrits du serveur',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('on ou off').setRequired(true).addChoices(...ONOFF)),
  execute: async i => {
    if (!panelAllowed(i)) return deny(i);
    const on = i.options.getString('etat') === 'on', g = i.guild, s = antiraid.settings(g.id);
    if (on === !!s.lockdown) return respond(i, { body: on ? 'Le serveur est **déjà** en lockdown.' : 'Le serveur n’est pas en lockdown.', ephemeral: true });
    if (!i.viaPrefix) await i.deferReply();
    const chans = g.channels.cache.filter(c => c.isTextBased?.() && !c.isThread?.() && c.permissionOverwrites);
    let done = 0, todo = [];
    if (on) {
      const before = {};
      for (const c of chans.values()) {
        const o = c.permissionOverwrites.cache.get(g.id);
        before[c.id] = o ? (o.allow.has(P.SendMessages) ? 'allow' : o.deny.has(P.SendMessages) ? 'deny' : 'none') : 'none';
        if (before[c.id] !== 'deny') todo.push(c);
      }
      // Noté avant de commencer : si le bot redémarre au milieu, « lockdown off » sait quand même tout rouvrir.
      s.lockdown = before;
      store.save();
      done = await ensemble(todo, c => c.permissionOverwrites.edit(g.id, { SendMessages: false }, { reason: `Lockdown par ${i.user.tag}` }));
      if (!done && todo.length) {
        s.lockdown = null;
        store.save();
        return fail(i, 'Aucun salon n’a pu être bloqué : donne-moi la permission « Gérer les rôles » (et « Gérer les salons »).');
      }
    } else {
      const was = s.lockdown || {}, left = {};
      todo = Object.keys(was).filter(id => was[id] !== 'deny').map(id => g.channels.cache.get(id)).filter(Boolean);
      done = await ensemble(todo, async c => {
        try { await c.permissionOverwrites.edit(g.id, { SendMessages: was[c.id] === 'allow' ? true : null }, { reason: `Fin du lockdown par ${i.user.tag}` }); } catch (e) { left[c.id] = was[c.id]; throw e; }
      });
      // Les salons pas rouverts restent notés : refaire la commande une fois la permission rendue suffit.
      s.lockdown = Object.keys(left).length ? left : null;
      store.save();
      if (!done && todo.length) return fail(i, 'Aucun salon n’a pu être rouvert : donne-moi la permission « Gérer les rôles » (et « Gérer les salons »), puis refais la commande.');
    }
    const missed = todo.length - done;
    const body = (on ? `**Lockdown activé** : ${done} salon${done > 1 ? 's' : ''} bloqué${done > 1 ? 's' : ''}. Fais \`${prefix(i)}lockdown off\` pour rouvrir.` : `**Lockdown terminé** : ${done} salon${done > 1 ? 's' : ''} rouvert${done > 1 ? 's' : ''}.`)
      + (missed ? `\n-# ${missed} pas changé${missed > 1 ? 's' : ''} : il me manque la permission dessus.` : '');
    return respond(i, { body, ephemeral: false });
  }
};

defs.filtre = {
  name: 'filtre',
  description: 'Filtre de mots interdits (sanctions de plus en plus fortes)',
  category: 'protection',
  perms: P.Administrator,
  options: b => b.addStringOption(o => o.setName('action').setDescription('Que faire').setRequired(true).addChoices({ name: 'voir', value: 'voir' }, { name: 'ajouter', value: 'ajouter' }, { name: 'retirer', value: 'retirer' }, { name: 'vider', value: 'vider' }))
    .addStringOption(o => o.setName('mots').setDescription('Mots séparés par des virgules')),
  execute: i => {
    if (!panelAllowed(i)) return deny(i);
    const s = require('../automod').settings(i.guildId);
    s.words = Array.isArray(s.words) ? s.words : [];
    const a = i.options.getString('action'), given = (i.options.getString('mots') || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 50);
    if ((a === 'ajouter' || a === 'retirer') && !given.length) return fail(i, 'Donne au moins un mot, par exemple : `ajouter mot1, mot2`.');
    if (a === 'ajouter') s.words = [...new Set([...s.words, ...given])].slice(0, 200);
    if (a === 'retirer') s.words = s.words.filter(w => !given.includes(w));
    if (a === 'vider') s.words = [];
    store.save();
    const list = s.words.length ? s.words.map(w => `||${w}||`).join(', ') : 'aucun';
    return i.reply({ components: [require('../ui').card(0x5865F2, `## Filtre de mots\n**Mots interdits (${s.words.length}) :** ${list}\n\n**Paliers sur 24 h :** 1re fois message effacé, 2e exclu 10 min, 3e exclu 1 h, 4e et plus exclu 1 jour\n-\n-# Le staff (Gérer les messages) n’est pas filtré.`.split('\n'))], flags: require('../ui').V2 | require('discord.js').MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
};

defs.captcha = {
  name: 'captcha',
  description: 'Installer la vérification par image (captcha)',
  category: 'protection',
  perms: P.ManageRoles,
  options: b => b.addRoleOption(o => o.setName('role').setDescription('Rôle donné après la vérification').setRequired(true)).addChannelOption(o => o.setName('salon').setDescription('Salon du message (sinon ici)')),
  execute: i => require('../captcha').setup(i)
};

module.exports = defs;
