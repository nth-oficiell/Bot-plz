// Compléments du site pour chaque bot : commandes et statut (communs à tous), et les réglages propres à chacun.
//
// Un champ « cf.<groupe>.<clé> » est gardé tel quel dans data/panel-config.json de la copie (guildconf) ;
// le bot le relit avec client.panelConf(serveur).<groupe>.<clé>. Les autres champs sont écrits par save().
const fs = require('fs');
const path = require('path');
const guildconf = require('./guildconf');

// Jamais proposés sur le site (voir botsettings).
const BLOCKED = new Set(['Raid', 'Dmall', 'Everyone', 'Boost']);

const fail = (status, message) => Object.assign(new Error(message), { status });
const list = x => (Array.isArray(x) ? x : []);
const opts = pairs => pairs.map(([value, label]) => ({ value, label }));
const date = ms => new Date(ms).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
const num = (key, label, min, max, value, more) => ({ key, label, type: 'number', min, max, value, ...more });

function req(dir, rel) {
  const file = path.join(dir, rel);
  if (!fs.existsSync(file)) throw fail(409, 'Cette copie du bot est trop ancienne : un owner doit lancer /sync, puis réessaie.');
  return require(file);
}

async function send(guild, channelId, payload) {
  const ch = guild.channels.cache.get(channelId);
  if (!ch) throw fail(400, 'Choisis d’abord le salon, puis enregistre.');
  try { return await ch.send(payload); } catch (e) { throw fail(400, `Envoi impossible dans #${ch.name} : ${e.message}`); }
}

// ------------------------------------------------------------------ commandes (tous les bots)

const NAMES = {
  Coin: dir => [...req(dir, 'src/coin.js').COMMANDS],
  Shield: dir => req(dir, 'src/commands/index.js').map(c => c.name),
  Gestion: dir => req(dir, 'src/permissions.js').commandNames(),
  'Gestion V4': dir => req(dir, 'src/prefix.js').names(),
};

function commandNames(product, dir, client) {
  const out = new Set();
  try { for (const n of NAMES[product]?.(dir) || []) out.add(n); } catch (e) { console.error('[panel] commandes :', e.message); }
  for (const n of client?.commands?.keys?.() || []) out.add(n);
  for (const n of client?.slashNames || []) out.add(n);
  return [...out].map(n => String(n).toLowerCase()).filter(n => !guildconf.HIDDEN.has(n)).sort();
}

// Pages communes à tous les bots : commandes, règles, accès, apparence.
function commonSections({ sub, dir, conf }, guild) {
  const names = commandNames(sub.product, dir, guild.client);
  const cmds = names.map(n => ({ value: n, label: n }));
  const look = conf.look || {};
  const roles = ids => list(ids).filter(id => guild.roles.cache.has(id));
  const channels = ids => list(ids).filter(id => guild.channels.cache.has(id));
  return [
    {
      id: 'commands', group: 'Commandes', title: 'Qui et où',
      desc: 'Les administrateurs du serveur gardent l’accès partout, sauf aux commandes désactivées.',
      fields: [
        ...(/^Gestion/.test(sub.product) ? [{ key: 'cmd.ModsOff', label: 'Modules désactivés', type: 'choices', options: Object.entries(guildconf.MODULES).map(([value, m]) => ({ value, label: m.label })), value: list(conf.cmdModsOff).filter(k => guildconf.MODULES[k]), hint: 'Coupe toutes les commandes d’un module sur ce serveur, sans toucher aux autres.' }] : []),
        { key: 'cmd.Off', label: 'Commandes désactivées', type: 'choices', options: cmds, value: list(conf.cmdOff).filter(n => names.includes(n)) },
        { key: 'cmd.Channels', label: 'Salons où le bot répond', type: 'channels', source: 'any', maxItems: 50, value: channels(conf.cmdChannels), hint: 'Aucun = partout. Une catégorie compte pour tous ses salons.' },
        { key: 'cmd.Roles', label: 'Rôles qui peuvent utiliser le bot', type: 'roles', maxItems: 25, value: roles(conf.cmdRoles), hint: 'Aucun = tout le monde. Les permissions du bot s’appliquent en plus.' },
        { key: 'cmd.BlockRoles', label: 'Rôles privés du bot', type: 'roles', maxItems: 25, value: roles(conf.cmdBlockRoles) },
        { key: 'cmd.BlockUsers', label: 'Membres privés du bot', type: 'lines', format: 'id', maxItems: 100, maxLength: 22, value: list(conf.cmdBlockUsers), hint: 'Un identifiant Discord par ligne.' },
      ],
    },
    {
      id: 'cmdrules', group: 'Commandes', title: 'Une par une',
      desc: 'Une règle remplace les réglages généraux pour sa commande.',
      fields: [{
        key: 'cmd.Rules', label: 'Règles', type: 'list', maxItems: 50, itemLabel: 'Règle', addLabel: 'Ajouter une règle',
        fields: [
          { key: 'cmd', label: 'Commande', type: 'select', options: cmds, value: names[0] || '' },
          num('wait', 'Attente par membre (secondes)', 0, 86400, 0),
          { key: 'roles', label: 'Rôles autorisés', type: 'roles', maxItems: 25, value: [] },
          { key: 'channels', label: 'Salons autorisés', type: 'channels', source: 'any', maxItems: 25, value: [] },
        ],
        value: list(conf.cmdRules).filter(r => names.includes(r.cmd)).map(r => ({ ...r, roles: roles(r.roles), channels: channels(r.channels) })),
      }],
    },
    {
      id: 'cmdcustom', group: 'Commandes', title: 'Personnalisées',
      desc: 'Le bot répond ton texte quand un membre écrit le mot choisi. Variables : {user}, {user.name}, {server}, {members}.',
      fields: [{
        key: 'cmd.Custom', label: 'Commandes personnalisées', type: 'list', maxItems: 50, itemLabel: 'Commande', addLabel: 'Ajouter une commande',
        fields: [
          { key: 'name', label: 'Mot qui la lance', type: 'text', maxLength: 32, value: '', placeholder: 'Ex. +regles', hint: 'Avec ton préfixe si tu veux. Majuscules sans importance.' },
          { key: 'reply', label: 'Réponse du bot', type: 'textarea', maxLength: 2000, value: '' },
          { key: 'del', label: 'Effacer le message du membre', type: 'bool', value: false },
        ],
        value: list(conf.cmdCustom),
      }],
    },
    {
      id: 'cmdreply', group: 'Commandes', title: 'Réponses et suivi',
      fields: [
        num('cmd.Wait', 'Attente entre deux fois la même commande (secondes)', 0, 86400, conf.cmdWait || 0, { hint: 'Par membre. 0 = aucune.' }),
        { key: 'cmd.Log', label: 'Noter chaque commande dans', type: 'channel', source: 'text', value: conf.cmdLog || null },
        { key: 'cmd.Msg', label: 'Message quand une commande est refusée', type: 'text', maxLength: 300, value: conf.cmdMsg || '', placeholder: 'Vide = seulement la raison' },
        { key: 'cmd.Quiet', label: 'Ne rien répondre aux commandes refusées', type: 'bool', value: Boolean(conf.cmdQuiet), hint: 'Sauf les commandes /, où Discord attend une réponse.' },
        { key: 'cmd.Clean', label: 'Effacer le message de la commande', type: 'bool', value: Boolean(conf.cmdClean), hint: 'Le bot doit pouvoir gérer les messages.' },
      ],
    },
    {
      id: 'look', group: 'Général', title: 'Apparence', desc: 'Pour tous les messages du bot sur ce serveur.',
      fields: [
        // Gestion et Gestion V4 ont déjà leur couleur dans « Préfixe et apparence ».
        ...(/^Gestion/.test(sub.product) ? [] : [{ key: 'cf.look.color', label: 'Couleur des messages', type: 'color', value: look.color || '', placeholder: 'Vide = sans couleur' }]),
        { key: 'cf.look.footer', label: 'Texte en bas des messages', type: 'text', maxLength: 80, value: look.footer || '', placeholder: 'Ex. le nom de ton serveur' },
        { key: 'cf.look.silent', label: 'Envoyer sans notification', type: 'bool', value: Boolean(look.silent), hint: 'Les réponses aux commandes / ne changent pas.' },
      ],
    },
  ];
}

function checkCommon(v) {
  const rules = v['cmd.Rules'];
  if (rules && new Set(rules.map(r => r.cmd)).size !== rules.length) throw fail(400, 'Deux règles visent la même commande.');
  const custom = v['cmd.Custom'];
  if (custom) {
    for (const c of custom) {
      c.name = String(c.name || '').trim().toLowerCase(); c.reply = String(c.reply || '').trim();
      if (!c.name || /\s/.test(c.name)) throw fail(400, 'Le mot d’une commande personnalisée doit être un seul mot, sans espace.');
      if (!c.reply) throw fail(400, `La commande « ${c.name} » n’a pas de réponse.`);
    }
    if (new Set(custom.map(c => c.name)).size !== custom.length) throw fail(400, 'Deux commandes personnalisées ont le même mot.');
  }
}

// ------------------------------------------------------------------ statut (tous les bots)

const STATUS_TYPES = opts([['Playing', 'Joue à'], ['Watching', 'Regarde'], ['Listening', 'Écoute'], ['Competing', 'Participe à'], ['Streaming', 'En stream'], ['Custom', 'Texte seul']]);
const PRESENCES = opts([['online', 'En ligne'], ['idle', 'Inactif'], ['dnd', 'Ne pas déranger'], ['invisible', 'Invisible']]);

function statusSection(sub) {
  const st = sub.status || {};
  return {
    id: 'statut', title: 'Statut', desc: 'Ce qui s’affiche sous le nom du bot dans la liste des membres.',
    fields: [
      { key: 'st.presence', label: 'Présence', type: 'select', options: PRESENCES, value: st.presence || 'online' },
      { key: 'st.type', label: 'Activité', type: 'select', options: STATUS_TYPES, value: st.type || 'Playing' },
      { key: 'st.text', label: 'Texte', type: 'text', maxLength: 128, value: st.text || '' },
      { key: 'st.url', label: 'Lien du stream', type: 'url', maxLength: 200, value: st.url || '', hint: 'Pour « En stream » : un lien Twitch ou YouTube.' },
      { key: 'st.rotate', label: 'Autres textes, chacun leur tour', type: 'lines', maxItems: 10, maxLength: 128, value: list(st.rotate) },
      num('st.minutes', 'Changer de texte toutes les (minutes)', 1, 1440, st.minutes || 5),
    ],
  };
}

function saveStatus({ sub, client, runner, saveDb }, v) {
  const keys = Object.keys(v).filter(k => k.startsWith('st.'));
  if (!keys.length) return;
  sub.status = { type: 'Playing', text: '', presence: 'online', ...(sub.status || {}) };
  for (const k of keys) sub.status[k.slice(3)] = v[k];
  saveDb();
  if (client) runner.applyStatus?.(client, sub);
}

// ------------------------------------------------------------------ réglages propres à chaque bot (par serveur)

// Musique et Musique V2 : mêmes réglages.
const MUSIC = {
  sections(m, guild, { dir, conf }) {
    const c = conf.mu || {};
    const max = req(dir, 'src/music.js').MAX_QUEUE;
    return [
      {
        id: 'music', group: 'Musique', title: 'Lecture',
        fields: [
          num('cf.mu.volume', 'Volume au démarrage (%)', 1, 100, c.volume || Number(req(dir, 'src/botconfig.js').get().defaultVolume) || 100, { hint: 'Compte à partir de la prochaine arrivée du bot en vocal.' }),
          num('cf.mu.volumeMax', 'Volume maximum (%)', 1, 100, c.volumeMax || 100),
          { key: 'cf.mu.loop', label: 'Boucle au démarrage', type: 'select', options: opts([['off', 'Aucune'], ['track', 'La musique en cours'], ['queue', 'Toute la file']]), value: c.loop || 'off' },
          num('cf.mu.perUser', 'Musiques par personne dans la file', 0, 100, c.perUser || 0, { hint: '0 = sans limite.' }),
          num('cf.mu.maxQueue', 'Musiques maximum dans la file', 1, max, c.maxQueue || max),
          num('cf.mu.maxMinutes', 'Durée maximum d’une musique (minutes)', 0, 1440, c.maxMinutes || 0, { hint: '0 = sans limite. Les directs passent toujours.' }),
          { key: 'cf.mu.words', label: 'Mots interdits dans le titre ou l’artiste', type: 'lines', maxItems: 50, maxLength: 60, value: list(c.words) },
        ],
      },
      {
        id: 'music-access', group: 'Musique', title: 'DJ et salons vocaux',
        desc: 'Sans rôle DJ choisi, tout le monde contrôle la musique.',
        fields: [
          { key: 'cf.mu.dj', label: 'Rôles DJ', type: 'roles', maxItems: 25, value: list(c.dj), hint: 'Eux seuls peuvent passer, arrêter, régler le volume… Une personne seule avec le bot garde le contrôle.' },
          { key: 'cf.mu.voice', label: 'Salons vocaux autorisés', type: 'channels', source: 'voice', maxItems: 50, value: list(c.voice), hint: 'Aucun = tous.' },
        ],
      },
      {
        id: 'music-news', group: 'Musique', title: 'Annonces',
        fields: [
          { key: 'cf.mu.announce', label: 'Annoncer chaque musique', type: 'bool', value: c.announce !== false },
          { key: 'cf.mu.channel', label: 'Salon des annonces', type: 'channel', source: 'text', value: c.channel || null, hint: 'Aucun = là où la commande est tapée.' },
        ],
      },
    ];
  },
};

const SANCTIONS = opts([['mute', 'Mute'], ['kick', 'Expulsion'], ['ban', 'Bannissement']]);

const MONEY_SECTIONS = [
  ['money-daily', 'Récompenses régulières', [
    ['start', 'Coins au premier message', 0, 1e6], ['daily', 'daily : coins par jour', 0, 1e6], ['streakEvery7', 'daily : bonus tous les 7 jours de suite', 0, 1e6], ['weekly', 'weekly : coins par semaine', 0, 1e7],
  ]],
  ['money-work', 'Travail et mendicité', [
    ['workMin', 'work : gain minimum', 0, 1e6], ['workMax', 'work : gain maximum', 0, 1e6], ['workMinutes', 'work : attente (minutes)', 1, 10080],
    ['begMin', 'beg : gain minimum', 0, 1e6], ['begMax', 'beg : gain maximum', 0, 1e6], ['begMinutes', 'beg : attente (minutes)', 1, 10080],
  ]],
  ['money-crime', 'Crime et vol', [
    ['crimeMin', 'crime : gain minimum', 0, 1e6], ['crimeMax', 'crime : gain maximum', 0, 1e6], ['crimeFail', 'crime : risque d’échec (%)', 0, 100], ['crimeMinutes', 'crime : attente (minutes)', 1, 10080],
    ['robWin', 'rob : chance de réussir (%)', 0, 100], ['robPercent', 'rob : part volée maximum (%)', 1, 100], ['robFine', 'rob : amende si raté', 0, 1e6], ['robMinutes', 'rob : attente (minutes)', 1, 10080],
  ]],
  ['money-talk', 'Discuter', [
    ['msgMin', 'Coins par message : minimum', 0, 1e6], ['msgMax', 'Coins par message : maximum (0 = aucun gain)', 0, 1e6], ['msgSeconds', 'Attente entre deux gains (secondes)', 1, 86400],
  ]],
  ['money-bet', 'Jeux', [['maxBet', 'Mise maximum (0 = sans limite)', 0, 1e9]]],
];
const RANGES = [['msgMin', 'msgMax'], ['workMin', 'workMax'], ['begMin', 'begMax'], ['crimeMin', 'crimeMax']];

const GUILD = {
  // ---------------------------------------------------------------- Giveaway
  Giveaway: {
    sections({ giveaway, store }, guild, { conf }) {
      const c = conf.gw || {};
      const s = store.get(guild.id);
      const all = giveaway.listForGuild(guild.id);
      const where = g => `#${guild.channels.cache.get(g.channelId)?.name || 'salon supprimé'}`;
      const people = g => { const n = list(g.participants).length; return `${n} participant${n > 1 ? 's' : ''}`; };
      const live = all.filter(g => !g.ended).sort((a, b) => a.endAt - b.endAt);
      const done = all.filter(g => g.ended).sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0)).slice(0, 15);
      const name = id => guild.members?.cache?.get(id)?.displayName || id;
      return [
        {
          id: 'bonus', group: 'Giveaways', title: 'Chances bonus',
          desc: 'Des rôles qui comptent pour plusieurs participations. Un membre garde son meilleur bonus.',
          fields: [{
            key: 'gw.bonus', label: 'Rôles bonus', type: 'list', maxItems: 5, itemLabel: 'Bonus', addLabel: 'Ajouter un rôle bonus', compact: true,
            fields: [{ key: 'roleId', label: 'Rôle', type: 'role', required: true, value: null }, num('entries', 'Participations', 2, 10, 2)],
            value: giveaway.cleanBonus(s.bonus).filter(b => guild.roles.cache.has(b.roleId)),
          }],
        },
        {
          id: 'gwrules', group: 'Giveaways', title: 'Conditions', desc: 'Valables pour tous les giveaways du serveur, en plus de celles de chaque giveaway.',
          fields: [
            { key: 'cf.gw.block', label: 'Rôles qui ne peuvent pas participer', type: 'roles', maxItems: 25, value: list(c.block).filter(id => guild.roles.cache.has(id)) },
            num('cf.gw.joinDays', 'Jours minimum sur le serveur', 0, 3650, c.joinDays || 0),
          ],
        },
        {
          id: 'gwnews', group: 'Giveaways', title: 'Annonces',
          fields: [
            { key: 'cf.gw.ping', label: 'Rôle mentionné au lancement', type: 'role', value: guild.roles.cache.has(c.ping) ? c.ping : null },
            { key: 'cf.gw.winText', label: 'Message des gagnants', type: 'textarea', maxLength: 1000, value: c.winText || '', placeholder: 'Vide = texte du bot', hint: 'Variables : {gagnants}, {prix}, {serveur}' },
            { key: 'cf.gw.dm', label: 'Prévenir les gagnants en message privé', type: 'bool', value: Boolean(c.dm) },
            { key: 'cf.gw.dmText', label: 'Texte ajouté au message privé', type: 'textarea', maxLength: 500, value: c.dmText || '', placeholder: 'Ex. ouvre un ticket pour recevoir ton lot' },
          ],
        },
        {
          id: 'live', group: 'Giveaways', title: `En cours (${live.length})`, fields: [], empty: 'Aucun giveaway en cours. Lance-en un depuis « Nouveau giveaway ».',
          items: live.map(g => ({
            title: g.prize, sub: `${where(g)}, ${people(g)}, ${g.paused ? 'en pause' : `fin le ${date(g.endAt)}`}`, url: giveaway.link(g),
            actions: [g.paused ? { id: `gw-unpause:${g.id}`, label: 'Reprendre' } : { id: `gw-pause:${g.id}`, label: 'Pause' }, { id: `gw-end:${g.id}`, label: 'Terminer', confirm: 'Le gagnant est tiré au sort tout de suite.' }],
          })),
        },
        {
          id: 'done', group: 'Giveaways', title: 'Terminés', fields: [], empty: 'Aucun giveaway terminé ces 30 derniers jours.',
          items: done.map(g => ({
            title: g.prize, sub: `${where(g)}, ${people(g)}, ${list(g.winners).length ? `gagné par ${g.winners.map(name).join(', ')}` : 'aucun gagnant'}`, url: giveaway.link(g),
            actions: [{ id: `gw-reroll:${g.id}`, label: 'Retirer au sort', confirm: 'Un nouveau gagnant est annoncé dans le salon.' }],
          })),
        },
      ];
    },
    save({ store }, guild, v) {
      if (!('gw.bonus' in v)) return;
      const bonus = v['gw.bonus'].map(({ roleId, entries }) => ({ roleId, entries }));
      const s = store.get(guild.id);
      if (bonus.length) s.bonus = bonus;
      else delete s.bonus;
      store.save();
    },
    check(m, guild, v) {
      if ('gw.bonus' in v && new Set(v['gw.bonus'].map(b => b.roleId)).size !== v['gw.bonus'].length) throw fail(400, 'Le même rôle bonus est choisi deux fois.');
    },
    async action({ giveaway, store }, guild, id, { sub }) {
      if (id === 'gw-start') {
        const s = store.get(guild.id);
        const channel = guild.channels.cache.get(s.channel);
        if (!channel) throw fail(400, 'Choisis d’abord le salon du giveaway.');
        if (!s.prix) throw fail(400, 'Écris d’abord le prix à gagner.');
        if (s.roleId && !guild.roles.cache.has(s.roleId)) throw fail(400, 'Le rôle requis n’existe plus, choisis-en un autre.');
        try {
          await giveaway.create(guild.client, guild, { id: String(sub.ownerId) }, {
            ...giveaway.draftOptions?.(s), channel, prize: s.prix, durationMs: s.end || 12 * 3600000, winnersCount: s.winners ?? 1, mode: s.mode, emoji: s.reaction || undefined,
            roleId: s.roleId || null, minAgeDays: s.minAgeDays || 0, boostersOnly: Boolean(s.boostersOnly), bonus: s.bonus,
            title: s.title || null, description: s.description || null, showHost: Boolean(s.lanceur), hostId: String(sub.ownerId),
          });
        } catch (e) { throw fail(400, `Lancement impossible : ${e.message}`); }
        return `Giveaway lancé dans #${channel.name}.`;
      }
      const [act, ref] = id.split(':');
      const run = {
        'gw-end': [giveaway.endGiveaway, 'Giveaway terminé, le résultat est annoncé.'], 'gw-pause': [giveaway.pause, 'Giveaway en pause.'],
        'gw-unpause': [giveaway.unpause, 'Giveaway repris.'], 'gw-reroll': [giveaway.reroll, 'Nouveau tirage annoncé.'],
      }[act];
      if (!run) throw fail(404, 'Action inconnue.');
      const gw = giveaway.find(ref, guild.id);
      if (!gw) throw fail(404, 'Ce giveaway n’existe plus.');
      let out;
      try { out = await run[0](guild.client, gw); } catch (e) { throw fail(400, e.message); }
      if (act === 'gw-reroll' && !out.length) throw fail(400, 'Aucun autre participant valide à tirer au sort.');
      return run[1];
    },
  },

  // ---------------------------------------------------------------- Voice Master
  'Voice Master': {
    sections(m, guild, { dir, conf }) {
      const c = conf.tv || {};
      const P = req(dir, 'src/lib/tempvoc.js').PRIVACY;
      return [
        {
          id: 'newroom', group: 'Vocaux', title: 'Salon créé',
          desc: 'Comment sont les salons à leur création. Leur propriétaire peut ensuite les changer.',
          fields: [
            { key: 'cf.tv.name', label: 'Nom', type: 'text', maxLength: 90, value: c.name || '', placeholder: 'Salon de {pseudo}', hint: 'Variables : {pseudo}, {utilisateur}, {serveur}' },
            // Rien de réglé : c'est la limite du salon générateur qui s'applique, donc c'est elle qu'on montre.
            num('cf.tv.limit', 'Places (0 = sans limite)', 0, 99, c.limit ?? guild.channels.cache.get(m.db.get().generators[guild.id])?.userLimit ?? 0),
            { key: 'cf.tv.privacy', label: 'Accès au départ', type: 'select', options: Object.entries(P).map(([value, p]) => ({ value, label: `${p.label} : ${p.desc}` })), value: c.privacy || 'public' },
            { key: 'cf.tv.category', label: 'Catégorie', type: 'channel', source: 'category', value: c.category || null, hint: 'Aucune = celle du salon générateur.' },
            num('cf.tv.bitrate', 'Qualité du son (kbps)', 0, 384, c.bitrate || 0, { hint: '0 = celle du salon générateur. Limité par le niveau de boost.' }),
            { key: 'cf.tv.welcome', label: 'Message d’accueil dans le salon', type: 'textarea', maxLength: 500, value: c.welcome || '', hint: 'Variables : {pseudo}, {serveur}' },
            { key: 'cf.tv.panel', label: 'Envoyer le panneau de contrôle dans le salon', type: 'bool', value: c.panel !== false },
          ],
        },
        {
          id: 'whocreate', group: 'Vocaux', title: 'Création et limites',
          fields: [
            { key: 'cf.tv.roles', label: 'Rôles autorisés', type: 'roles', maxItems: 25, value: list(c.roles).filter(id => guild.roles.cache.has(id)), hint: 'Aucun = tout le monde.' },
            num('cf.tv.max', 'Salons ouverts en même temps (0 = sans limite)', 0, 200, c.max || 0),
            num('cf.tv.delay', 'Attente avant de supprimer un salon vide (secondes)', 0, 600, c.delay || 0),
          ],
        },
        {
          id: 'voicestats', group: 'Panneaux', title: 'Statistiques',
          desc: 'Membres, personnes en ligne et en vocal, mis à jour tout seul.',
          actions: [{ id: 'vm-stats', label: 'Envoyer les statistiques', hint: 'Remplace l’ancien panneau.' }],
          fields: [{ key: 'cf.tv.stats', label: 'Salon des statistiques', type: 'channel', source: 'text', value: c.stats || m.db.get().stats?.[guild.id]?.channelId || null }],
        },
      ];
    },
    async action(m, guild, id, { dir, conf }) {
      if (id !== 'vm-stats') throw fail(404, 'Action inconnue.');
      const ch = guild.channels.cache.get(conf.tv?.stats || m.db.get().stats?.[guild.id]?.channelId);
      if (!ch) throw fail(400, 'Choisis d’abord le salon.');
      try { await req(dir, 'src/lib/stats.js').postPanel(ch); } catch (e) { throw fail(400, `Envoi impossible dans #${ch.name} : ${e.message}`); }
      return 'Statistiques envoyées.';
    },
  },

  Musique: MUSIC,
  'Musique V2': MUSIC,

  // ---------------------------------------------------------------- Blacklist
  Blacklist: {
    sections(m, guild, { conf }) {
      const c = conf.bl || {};
      return [{
        id: 'blsanction', group: 'Protection', title: 'Sanction',
        fields: [
          { key: 'cf.bl.action', label: 'Sanction', type: 'select', options: opts([['ban', 'Bannissement'], ['kick', 'Expulsion']]), value: c.action || 'ban' },
          num('cf.bl.days', 'Effacer ses messages des derniers jours', 0, 7, c.days || 0, { hint: 'Pour un bannissement. 0 = garder ses messages.' }),
          { key: 'cf.bl.dm', label: 'Prévenir la personne en message privé', type: 'bool', value: Boolean(c.dm) },
          { key: 'cf.bl.dmText', label: 'Texte du message privé', type: 'textarea', maxLength: 1000, value: c.dmText || '', placeholder: 'Vide = la raison de la blacklist' },
        ],
      }, {
        id: 'blexempt', group: 'Protection', title: 'Exceptions',
        desc: 'Ces personnes restent sur ce serveur même si elles sont blacklistées.',
        fields: [{ key: 'cf.bl.exempt', label: 'Identifiants Discord', type: 'lines', format: 'id', maxItems: 100, maxLength: 22, value: list(c.exempt) }],
      }, {
        id: 'guard', group: 'Protection', title: 'Bannissement automatique',
        desc: 'Ce que le bot fait des personnes blacklistées sur ce serveur.',
        actions: [{ id: 'bl-scan', label: 'Vérifier les membres présents', hint: 'Sanctionne ceux qui sont déjà blacklistés.', confirm: 'Les personnes blacklistées déjà sur ce serveur sont sanctionnées tout de suite.' }],
        fields: [
          { key: 'cf.bl.join', label: 'Bannir à leur arrivée', type: 'bool', value: c.join !== false },
          { key: 'cf.bl.message', label: 'Bannir si elles écrivent un message', type: 'bool', value: c.message !== false },
          { key: 'cf.bl.log', label: 'Salon des logs', type: 'channel', source: 'text', value: c.log || null },
        ],
      }];
    },
    async action(m, guild, id, { dir }) {
      if (id !== 'bl-scan') throw fail(404, 'Action inconnue.');
      let n;
      try { n = await req(dir, 'src/guard.js').scan(guild.client, guild); } catch (e) { throw fail(400, `Vérification impossible : ${e.message}`); }
      return n ? `${n} personne${n > 1 ? 's' : ''} blacklistée${n > 1 ? 's' : ''} trouvée${n > 1 ? 's' : ''}, regarde les logs.` : 'Personne de blacklisté sur ce serveur.';
    },
  },

  // ---------------------------------------------------------------- Event
  Event: {
    sections({ E }, guild) {
      const c = E.conf(guild.id);
      const g = E.guild(guild.id);
      const top = Object.entries(g.points || {}).sort((a, b) => b[1] - a[1]).slice(0, 25);
      return [
        {
          id: 'amounts', group: 'Points', title: 'Gains et rythme',
          fields: [
            num('evc.dropMin', 'Points à attraper : minimum', 1, 1000, c.dropMin), num('evc.dropMax', 'Points à attraper : maximum', 1, 1000, c.dropMax),
            num('evc.quizPoints', 'Points gagnés au quiz', 1, 1000, c.quizPoints), num('evc.quizHours', 'Un quiz toutes les (heures)', 1, 168, c.quizHours),
            { key: 'evc.pingRole', label: 'Rôle mentionné', type: 'role', value: guild.roles.cache.has(c.pingRole) ? c.pingRole : null, hint: 'Aucun = personne n’est mentionné.' },
          ],
        },
        {
          id: 'wheelset', group: 'Panneaux', title: 'Lots de la roue',
          desc: 'Renvoie le panneau de la roue après un changement, l’ancien garde l’ancien texte.',
          fields: [
            num('evc.cost', 'Prix d’un tour (points)', 1, 10000, c.cost),
            { key: 'evc.prizes', label: 'Durées à gagner', type: 'choices', options: E.PRIZES.map(p => ({ value: String(p), label: String(p) })), value: c.prizes.map(String) },
            { key: 'evc.bots', label: 'Bots à gagner', type: 'choices', options: E.wheelBots().filter(p => !BLOCKED.has(p)).map(p => ({ value: p, label: p })), value: list(c.bots), hint: 'Aucun = tous.' },
          ],
        },
        {
          id: 'droptext', group: 'Points', title: 'Texte des points',
          fields: [
            { key: 'evc.dropTitle', label: 'Titre', type: 'text', maxLength: 100, value: c.dropTitle || '', placeholder: 'Points à récupérer' },
            { key: 'evc.dropText', label: 'Texte', type: 'textarea', maxLength: 500, value: c.dropText || '' },
          ],
        },
        {
          id: 'questions', group: 'Points', title: 'Mes questions de quiz',
          desc: 'Elles se mélangent à celles du bot, une fois sur deux.',
          fields: [
            { key: 'evc.onlyOwn', label: 'Utiliser seulement mes questions', type: 'bool', value: Boolean(c.onlyOwn) },
            {
              key: 'evc.questions', label: 'Questions', type: 'list', maxItems: 50, itemLabel: 'Question', addLabel: 'Ajouter une question',
              fields: [
                { key: 'question', label: 'Question', type: 'text', maxLength: 300, required: true, value: '' },
                { key: 'good', label: 'Bonne réponse', type: 'text', maxLength: 80, required: true, value: '' },
                { key: 'bad1', label: 'Mauvaise réponse', type: 'text', maxLength: 80, required: true, value: '' },
                { key: 'bad2', label: 'Mauvaise réponse (facultatif)', type: 'text', maxLength: 80, value: '' },
                { key: 'bad3', label: 'Mauvaise réponse (facultatif)', type: 'text', maxLength: 80, value: '' },
                { key: 'explain', label: 'Explication (facultatif)', type: 'text', maxLength: 300, value: '' },
              ],
              value: list(c.questions),
            },
          ],
        },
        {
          id: 'members', group: 'Points', title: 'Points des membres', desc: 'Écris un identifiant et son nouveau total. 0 remet ses points à zéro.',
          actions: [{ id: 'event-reset', label: 'Remettre tout le monde à zéro', confirm: 'Tous les points de ce serveur sont effacés définitivement.' }],
          fields: [
            { key: 'evp.who', label: 'Identifiant du membre', type: 'id', value: '' }, num('evp.points', 'Nouveau total', 0, 1e6, 0),
          ],
          empty: 'Personne n’a encore de points.',
          items: top.map(([id, n]) => ({ title: guild.members?.cache?.get(id)?.displayName || id, sub: `${id}, ${n} point${n > 1 ? 's' : ''}`, actions: [] })),
        },
      ];
    },
    check({ E }, guild, v) {
      const next = { ...E.conf(guild.id) };
      for (const k of Object.keys(v)) if (k.startsWith('evc.')) next[k.slice(4)] = v[k];
      if (next.dropMin > next.dropMax) throw fail(400, 'Le minimum de points dépasse le maximum.');
      if (list(v['evc.questions']).some(q => { const a = [q.good, q.bad1, q.bad2, q.bad3].filter(Boolean).map(x => x.toLowerCase()); return new Set(a).size !== a.length; })) throw fail(400, 'Une question a deux réponses identiques.');
      if (!next.prizes.length) throw fail(400, 'Garde au moins une durée à gagner.');
      if ('evp.points' in v && !v['evp.who']) throw fail(400, 'Écris l’identifiant du membre.');
    },
    save({ E }, guild, v) {
      const g = E.guild(guild.id);
      const keys = Object.keys(v).filter(k => k.startsWith('evc.'));
      if (keys.length) {
        g.conf = { ...(g.conf || {}) };
        for (const k of keys) g.conf[k.slice(4)] = v[k];
        if (v['evc.prizes']) g.conf.prizes = E.PRIZES.filter(p => v['evc.prizes'].includes(String(p)));
        if (v['evc.quizHours'] && g.quiz?.nextAt) g.quiz.nextAt = Math.min(g.quiz.nextAt, Date.now() + v['evc.quizHours'] * E.HOUR);
      }
      if (v['evp.who']) {
        const n = v['evp.points'] ?? 0;
        if (n) g.points[v['evp.who']] = n;
        else delete g.points[v['evp.who']];
      }
      E.save();
    },
    actions: ['event-reset'],
    async action({ E }, guild) {
      E.guild(guild.id).points = {};
      E.save();
      return 'Tous les points sont remis à zéro.';
    },
  },

  // ---------------------------------------------------------------- Coin
  Coin: {
    sections(m, guild, { dir }) {
      const db = guild.client.db;
      if (!db) return [];
      const c = req(dir, 'src/coin.js').money(db, guild.id);
      const rich = Object.entries(db.users || {}).filter(([k]) => k.startsWith(`${guild.id}-`)).map(([k, a]) => [k.slice(guild.id.length + 1), a])
        .sort((a, b) => (b[1].wallet + b[1].bank) - (a[1].wallet + a[1].bank)).slice(0, 25);
      return [
        ...MONEY_SECTIONS.map(([id, title, rows]) => ({ id, group: 'Économie', title, fields: rows.map(([k, label, min, max]) => num(`money.${k}`, label, min, max, c[k])) })),
        {
          id: 'accounts', group: 'Membres', title: 'Comptes', desc: 'Écris un identifiant, puis son nouveau solde.',
          actions: [{ id: 'coin-reset', label: 'Remettre l’économie à zéro', confirm: 'Les coins, objets et bâtiments de tous les membres de ce serveur sont effacés définitivement.' }],
          fields: [
            { key: 'acc.who', label: 'Identifiant du membre', type: 'id', value: '' }, num('acc.wallet', 'Coins en poche', 0, 1e12, 0), num('acc.bank', 'Coins en banque', 0, 1e12, 0),
          ],
          empty: 'Personne n’a encore de compte.',
          items: rich.map(([id, a]) => ({ title: guild.members?.cache?.get(id)?.displayName || id, sub: `${id}, ${a.wallet} en poche, ${a.bank} en banque`, actions: [] })),
        },
      ];
    },
    actions: ['coin-reset'],
    async action(m, guild) {
      const { db } = guild.client;
      for (const k of Object.keys(db?.users || {})) if (k.startsWith(`${guild.id}-`)) delete db.users[k];
      guild.client.saveDB?.();
      return 'L’économie est remise à zéro.';
    },
    check(m, guild, v, { dir }) {
      if (('acc.wallet' in v || 'acc.bank' in v) && !v['acc.who']) throw fail(400, 'Écris l’identifiant du membre.');
      const next = { ...req(dir, 'src/coin.js').money(guild.client.db || {}, guild.id) };
      for (const k of Object.keys(v)) if (k.startsWith('money.')) next[k.slice(6)] = v[k];
      for (const [a, b] of RANGES) if (next[a] > next[b]) throw fail(400, `${a === 'msgMin' ? 'Discuter' : a.replace('Min', '')} : le gain minimum dépasse le maximum.`);
    },
    save(m, guild, v, { dir }) {
      if (v['acc.who']) {
        const a = req(dir, 'src/rp/store.js').account(guild.client, guild.id, v['acc.who']);
        a.wallet = v['acc.wallet'] ?? 0;
        a.bank = v['acc.bank'] ?? 0;
        guild.client.saveDB?.();
      }
      const keys = Object.keys(v).filter(k => k.startsWith('money.'));
      if (!keys.length) return;
      const mine = ((guild.client.db.money ??= {})[guild.id] ??= {});
      for (const k of keys) mine[k.slice(6)] = v[k];
      guild.client.saveDB?.();
    },
  },

  // ---------------------------------------------------------------- Shield
  Shield: {
    sections({ db, mods }, guild, { conf }) {
      const g = db.guild(guild.id);
      const here = ids => list(ids).map(String).filter(id => guild.roles.cache.has(id));
      const allMods = [{ value: 'all', label: 'Tous les modules' }, { value: 'protections', label: 'Protections du serveur' }, ...Object.entries(mods).map(([value, d]) => ({ value, label: d.label }))];
      return [
        {
          id: 'shield-perms', group: 'Accès', title: 'Permissions',
          fields: [
            { key: 'sh.owners', label: 'Owners du bot sur ce serveur', type: 'lines', format: 'id', maxItems: 25, maxLength: 22, value: list(g.owners).map(String), hint: 'Un identifiant Discord par ligne. Ils ont accès à tout.' },
            { key: 'sh.protection', label: 'Rôles qui gèrent la protection', type: 'roles', maxItems: 25, value: here(g.perms.protection) },
            { key: 'sh.blacklist', label: 'Rôles qui gèrent la blacklist', type: 'roles', maxItems: 25, value: here(g.perms.blacklist) },
          ],
        },
        {
          id: 'shield-white', group: 'Accès', title: 'Whitelist', desc: 'Les membres que la protection laisse tranquilles.',
          fields: [{
            key: 'sh.white', label: 'Membres épargnés', type: 'list', maxItems: 100, itemLabel: 'Membre', addLabel: 'Ajouter un membre',
            fields: [{ key: 'id', label: 'Identifiant Discord', type: 'id', required: true, value: '' }, { key: 'mods', label: 'Modules', type: 'choices', options: allMods, value: ['all'] }],
            value: Object.entries(g.whitelist).map(([id, m]) => ({ id, mods: list(m) })),
          }],
        },
        {
          id: 'shield-calm', group: 'Accès', title: 'Salons et rôles ignorés', desc: 'La protection des messages n’y surveille rien.',
          fields: [
            { key: 'cf.sh.channels', label: 'Salons ou catégories', type: 'channels', source: 'any', maxItems: 50, value: list(conf.sh?.channels).filter(id => guild.channels.cache.has(id)) },
            { key: 'cf.sh.roles', label: 'Rôles', type: 'roles', maxItems: 25, value: here(conf.sh?.roles) },
          ],
        },
        {
          id: 'shield-black', group: 'Protection', title: 'Blacklist', desc: 'Bannis tout de suite, et à nouveau s’ils reviennent. Retirer quelqu’un le débannit.',
          fields: [{
            key: 'sh.black', label: 'Personnes blacklistées', type: 'list', maxItems: 200, itemLabel: 'Personne', addLabel: 'Ajouter une personne', compact: true,
            fields: [{ key: 'id', label: 'Identifiant Discord', type: 'id', required: true, value: '' }, { key: 'reason', label: 'Raison', type: 'text', maxLength: 200, value: '' }],
            value: Object.entries(g.blacklist).map(([id, b]) => ({ id, reason: b.reason || '' })),
          }],
        },
      ];
    },
    check(m, guild, v, { sub }) {
      for (const k of ['sh.white', 'sh.black']) if (v[k] && new Set(v[k].map(x => x.id)).size !== v[k].length) throw fail(400, 'Le même identifiant est écrit deux fois.');
      if (v['sh.white']?.some(x => !x.mods.length)) throw fail(400, 'Choisis au moins un module pour chaque membre épargné.');
      const safe = [guild.ownerId, sub.ownerId, guild.client.user.id].map(String);
      if (v['sh.black']?.some(x => safe.includes(x.id))) throw fail(400, 'Tu ne peux pas blacklister le propriétaire du serveur, celui du bot ni le bot.');
    },
    save({ db }, guild, v, { sub }) {
      const g = db.guild(guild.id);
      const merge = (old, next) => [...list(old).filter(id => !guild.roles.cache.has(String(id))), ...next];
      if ('sh.owners' in v) g.owners = v['sh.owners'];
      if ('sh.protection' in v) g.perms.protection = merge(g.perms.protection, v['sh.protection']);
      if ('sh.blacklist' in v) g.perms.blacklist = merge(g.perms.blacklist, v['sh.blacklist']);
      if ('sh.white' in v) g.whitelist = Object.fromEntries(v['sh.white'].map(x => [x.id, x.mods.includes('all') ? ['all'] : x.mods]));
      if ('sh.black' in v) {
        const old = g.blacklist;
        g.blacklist = Object.fromEntries(v['sh.black'].map(x => [x.id, { by: String(sub.ownerId), at: Date.now(), ...(old[x.id] || {}), reason: x.reason || 'Aucune raison' }]));
        const added = Object.keys(g.blacklist).filter(id => !old[id]);
        const removed = Object.keys(old).filter(id => !g.blacklist[id]);
        // En arrière-plan : le site n'attend pas Discord.
        (async () => {
          for (const id of added) await guild.bans.create(id, { reason: `Blacklist : ${g.blacklist[id].reason}` }).catch(e => console.error('[panel] blacklist :', e.message));
          for (const id of removed) await guild.bans.remove(id, 'Retrait de blacklist').catch(() => {});
        })();
      }
      db.save();
    },
  },

  // ---------------------------------------------------------------- Sanction
  Sanction: {
    sections(m, guild, { conf }) {
      const c = conf.sa || {};
      return [
        {
          id: 'sanction-logs', group: 'Général', title: 'Logs et messages privés',
          fields: [
            { key: 'cf.sa.log', label: 'Salon où chaque sanction est notée', type: 'channel', source: 'text', value: c.log || null },
            { key: 'cf.sa.dm', label: 'Prévenir la personne en message privé', type: 'bool', value: Boolean(c.dm) },
            { key: 'cf.sa.dmText', label: 'Texte ajouté au message privé', type: 'textarea', maxLength: 500, value: c.dmText || '', placeholder: 'Ex. le lien pour contester' },
          ],
        },
        {
          id: 'sanction-rules', group: 'Général', title: 'Règles',
          fields: [
            { key: 'cf.sa.reason', label: 'Raison obligatoire', type: 'bool', value: Boolean(c.reason) },
            { key: 'cf.sa.safe', label: 'Rôles protégés', type: 'roles', maxItems: 25, value: list(c.safe).filter(id => guild.roles.cache.has(id)), hint: 'Leurs membres ne peuvent pas être sanctionnés avec le bot.' },
            num('cf.sa.expire', 'Un avertissement compte pendant (jours)', 0, 3650, c.expire || 0, { hint: 'Pour les sanctions automatiques. 0 = toujours.' }),
          ],
        },
        {
          id: 'sanction-auto', group: 'Général', title: 'Sanctions automatiques',
          desc: 'Donnée par /avert quand un membre atteint ce nombre d’avertissements.',
          fields: [{
            key: 'cf.sa.rules', label: 'Paliers', type: 'list', maxItems: 10, itemLabel: 'Palier', addLabel: 'Ajouter un palier', compact: true,
            fields: [num('count', 'Avertissements', 1, 100, 3), { key: 'action', label: 'Sanction', type: 'select', options: SANCTIONS, value: 'mute' }, num('minutes', 'Durée du mute (min)', 1, 40320, 60)],
            value: list(c.rules),
          }],
        },
      ];
    },
    check({ db }, guild, v) {
      const rules = v['cf.sa.rules'];
      if (!rules) return;
      if (new Set(rules.map(r => r.count)).size !== rules.length) throw fail(400, 'Deux paliers ont le même nombre d’avertissements.');
      const mute = 'sa.mute' in v ? v['sa.mute'] : db.getDb().muteRole;
      if (rules.some(r => r.action === 'mute') && !guild.roles.cache.has(mute)) throw fail(400, 'Choisis d’abord le rôle mute.');
    },
  },

  // ---------------------------------------------------------------- Ghost backup
  'Ghost backup JS': {
    sections(m, guild, { dir, sub }) {
      const auto = req(dir, 'src/auto.js');
      const c = auto.conf(guild.client, guild.id);
      const mods = req(dir, 'src/modules.js').MODULES;
      const store = req(dir, 'src/store.js');
      const mine = store.list(sub.ownerId);
      return [
        {
          id: 'autobackup', group: 'Sauvegardes', title: 'Sauvegarde automatique',
          desc: `Rangées avec celles du propriétaire du bot (/backup), ${mine.length} sur ${store.MAX_BACKUPS} utilisées.`,
          actions: [{ id: 'gb-now', label: 'Sauvegarder maintenant', hint: 'Avec les éléments choisis ici.' }],
          fields: [
            { key: 'cf.gb.on', label: 'Activée', type: 'bool', value: c.on },
            num('cf.gb.hours', 'Toutes les (heures)', 1, 720, c.hours),
            num('cf.gb.keep', 'Garder les dernières', 1, 10, c.keep),
            { key: 'cf.gb.name', label: 'Nom des sauvegardes', type: 'text', maxLength: 40, value: c.name || '', placeholder: 'Auto et le nom du serveur', hint: 'La date est ajoutée.' },
            { key: 'cf.gb.log', label: 'Prévenir dans le salon', type: 'channel', source: 'text', value: c.log || null },
            { key: 'cf.gb.modules', label: 'À sauvegarder', type: 'choices', options: mods.map(x => ({ value: x.key, label: x.label })), value: c.modules },
          ],
        },
        {
          id: 'backups', group: 'Sauvegardes', title: 'Mes sauvegardes', fields: [], empty: 'Aucune sauvegarde pour l’instant.',
          items: mine.map(b => ({
            title: b.name, sub: `n°${b.id}, ${b.guildName || 'serveur inconnu'}, le ${date(b.createdAt)}, ${b.channels} salons, ${b.roles} rôles`,
            actions: [{ id: `gb-del:${b.id}`, label: 'Supprimer', confirm: 'La sauvegarde est supprimée définitivement.' }],
          })),
        },
      ];
    },
    check(m, guild, v) {
      if (v['cf.gb.modules'] && !v['cf.gb.modules'].length) throw fail(400, 'Choisis au moins un élément à sauvegarder.');
    },
    async action(m, guild, id, { dir, sub }) {
      if (id === 'gb-now') {
        try { return `Sauvegarde « ${(await req(dir, 'src/auto.js').backupNow(guild.client, sub, guild)).name} » faite.`; } catch (e) { throw fail(400, `Sauvegarde impossible : ${e.message}`); }
      }
      const del = /^gb-del:(\d+)$/.exec(id);
      if (!del) throw fail(404, 'Action inconnue.');
      if (!req(dir, 'src/store.js').remove(sub.ownerId, del[1])) throw fail(404, 'Cette sauvegarde n’existe plus.');
      return 'Sauvegarde supprimée.';
    },
  },

  // ---------------------------------------------------------------- OAuth2 Restore
  'OAuth2 Restore': {
    sections(m, guild, { conf, dir }) {
      const c = conf.oa || {};
      let saved = null;
      try { saved = req(dir, 'src/store.js').all?.().length ?? null; } catch {}
      return [
        {
          id: 'verify', group: 'Vérification', title: 'Rôle et logs', desc: saved == null ? '' : `${saved} compte${saved > 1 ? 's' : ''} sauvegardé${saved > 1 ? 's' : ''} par ce bot.`,
          fields: [
            { key: 'cf.oa.role', label: 'Rôle donné après vérification', type: 'role', give: true, value: c.role || null, hint: 'Aucun = le rôle de la configuration du bot.' },
            { key: 'cf.oa.remove', label: 'Rôle retiré après vérification', type: 'role', give: true, value: c.remove || null },
            num('cf.oa.minAge', 'Âge minimum du compte pour avoir le rôle (jours)', 0, 3650, c.minAge || 0),
            { key: 'cf.oa.log', label: 'Salon des logs', type: 'channel', source: 'text', value: c.log || null },
          ],
        },
        {
          id: 'verifypanel', group: 'Vérification', title: 'Panneau de vérification',
          actions: [{ id: 'oa-panel', label: 'Envoyer le panneau', hint: 'Le même que /verify.' }],
          fields: [
            { key: 'cf.oa.channel', label: 'Salon du panneau', type: 'channel', source: 'text', value: c.channel || null },
            { key: 'cf.oa.button', label: 'Texte du bouton', type: 'text', maxLength: 80, value: c.button || '', placeholder: 'Autoriser sur Discord' },
            { key: 'cf.oa.title', label: 'Titre', type: 'text', maxLength: 100, value: c.title || '', placeholder: 'Vérification' },
            { key: 'cf.oa.desc', label: 'Texte', type: 'textarea', maxLength: 500, value: c.desc || '', placeholder: 'Autorise le bot à te rajouter si le serveur est recréé.' },
          ],
        },
      ];
    },
    async action(m, guild, id, { dir, sub, conf }) {
      if (id !== 'oa-panel') throw fail(404, 'Action inconnue.');
      if (!guild.channels.cache.has(conf.oa?.channel)) throw fail(400, 'Choisis d’abord le salon.');
      const { ok, payload } = await req(dir, 'commands/verify.js').build(guild.client, sub, guild.id);
      if (!ok) throw fail(400, 'La vérification n’est pas prête. Remplis le client secret dans la configuration du bot, puis lance /verify pour voir ce qui manque.');
      await send(guild, conf.oa.channel, payload);
      return 'Panneau envoyé.';
    },
  },

  Manager: { sections: () => [] },
};

// ------------------------------------------------------------------ réglages du bot entier

const NAMES_BASE = {
  prix: 'prix', gain: 'gain par cycle', heures: 'durée (heures)', utilisations: 'utilisations',
  prixMin: 'prix de vente minimum', prixMax: 'prix de vente maximum', recolteMin: 'récolte minimum', recolteMax: 'récolte maximum',
  cooldownRecolteMin: 'attente entre deux récoltes (minutes)', cooldownVenteMin: 'attente entre deux ventes (minutes)',
  creation: 'Créer une team', prixRep: 'Un point de réputation', repArmee: 'Réputation pour avoir une armée', cadenas: 'Cadenas', troupes: 'Troupes par formation',
  prixFormation: 'Prix d’une formation', minutesFormation: 'Durée d’une formation (minutes)', prixAmelioration: 'Prix d’une amélioration',
  minutesAmelioration: 'Durée d’une amélioration (minutes)', secondesSoinParBlesse: 'Soin par blessé (secondes)',
};
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Une case par nombre de shop.json, avec sa valeur du moment.
function baseSections(base, shop) {
  const field = (key, label) => num(`base.${key}`, label, 1, 1e9, base.get(key));
  const of = (group, name) => Object.entries(shop[group]).filter(([, x]) => typeof x === 'number').map(([k]) => field(`${group}.${k}`, name(k)));
  return [
    { id: 'base-build', title: 'Bâtiments', desc: 'Ces prix valent sur tous les serveurs du bot.', fields: [
      ...Object.keys(shop.batiments).flatMap(b => ['prix', 'gain'].map(k => ({ ...field(`batiments.${b}.${k}`, cap(NAMES_BASE[k])), row: cap(b) }))),
      field('cycleMinutes', 'Durée d’un cycle (minutes)'), field('entrepotMax', 'Coins maximum dans l’entrepôt'),
    ] },
    { id: 'base-items', title: 'Objets, minerais et récolte', desc: 'Ces prix valent sur tous les serveurs du bot.', fields: [
      ...of('antirob', k => `Antirob : ${NAMES_BASE[k]}`), ...of('wagon', k => `Wagon : ${NAMES_BASE[k]}`), ...of('minerais', k => `${cap(k)} : prix de vente`), ...of('drogue', k => `Récolte : ${NAMES_BASE[k]}`),
    ] },
    { id: 'base-team', title: 'Teams', desc: 'Ces prix valent sur tous les serveurs du bot.', fields: of('team', k => NAMES_BASE[k] || cap(k)) },
  ];
}

const BOT = {
  Coin: {
    sections({ client, dir }) {
      if (!client?.db) return [];
      return baseSections(req(dir, 'src/rp/base.js'), req(dir, 'src/rp/ui.js').shop);
    },
    check({ dir }, v) {
      const at = k => v[`base.${k}`] ?? req(dir, 'src/rp/base.js').get(k);
      if (!Object.keys(v).some(k => k.startsWith('base.drogue.'))) return;
      for (const k of ['prix', 'recolte']) if (at(`drogue.${k}Min`) > at(`drogue.${k}Max`)) throw fail(400, 'Récolte : un minimum dépasse son maximum.');
    },
    save({ client, dir }, v) {
      const patch = Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith('base.')).map(([k, x]) => [k.slice(5), x]));
      if (!Object.keys(patch).length) return;
      Object.assign(client.db.base ??= {}, patch);
      req(dir, 'src/rp/base.js').apply(patch);
      client.saveDB?.();
    },
  },
  Manager: {
    sections({ dir }) {
      const c = guildconf.get(dir, 'bot').mg || {};
      return [{
        id: 'give', title: 'Donner des bots', desc: 'Règles de la commande /donner.',
        fields: [
          { key: 'cf.mg.staff', label: 'Personnes qui peuvent aussi donner des bots', type: 'lines', format: 'id', maxItems: 25, maxLength: 22, value: list(c.staff), hint: 'Un identifiant Discord par ligne. Elles ne peuvent pas en retirer.' },
          num('cf.mg.months', 'Durée par défaut (mois)', 1, 24, c.months || 1),
          num('cf.mg.maxMonths', 'Durée maximum (mois)', 1, 24, c.maxMonths || 24),
        ],
      }];
    },
    check({ dir }, v) {
      const c = guildconf.get(dir, 'bot').mg || {};
      if ((v['cf.mg.months'] ?? c.months ?? 1) > (v['cf.mg.maxMonths'] ?? c.maxMonths ?? 24)) throw fail(400, 'La durée par défaut dépasse la durée maximum.');
    },
  },
};

// Range les champs « cf.<groupe>.<clé> » et ceux des commandes.
function saveConf(dir, gid, v) {
  const cur = guildconf.get(dir, gid);
  const patch = {};
  for (const [k, val] of Object.entries(v)) {
    const m = /^cf\.(\w+)\.(\w+)$/.exec(k);
    if (m) (patch[m[1]] ??= { ...(cur[m[1]] || {}) })[m[2]] = val;
    if (k.startsWith('cmd.')) patch[`cmd${k.slice(4)}`] = val;
  }
  if (Object.keys(patch).length) guildconf.set(dir, gid, patch);
}

module.exports = { GUILD, BOT, commandNames, commonSections, checkCommon, statusSection, saveStatus, saveConf };
