// Réglages communs à Gestion et Gestion V4 (panel web) : bienvenue, tickets, vocaux temporaires,
// soutien, prison, honeypot, compteurs, permissions… Les deux bots gardent ces réglages sous les
// mêmes clés de leur store, serveur par serveur : on lit et on écrit au même endroit que leurs commandes.
const fs = require('fs');
const path = require('path');

const fail = (status, message) => Object.assign(new Error(message), { status });
const opt = (dir, name) => {
  const file = path.join(dir, 'src', `${name}.js`);
  return fs.existsSync(file) ? require(file) : null;
};

function load(dir) {
  return {
    store: opt(dir, 'store'),
    tickets: opt(dir, 'tickets'),
    ticketdata: opt(dir, 'ticketdata'),
    iaping: opt(dir, 'iaping'),
    tempvoice: opt(dir, 'tempvoice'),
    soutien: opt(dir, 'soutien'),
    compteur: opt(dir, 'compteur'),
    permissions: opt(dir, 'permissions'),
    verify: opt(dir, 'verify'),
    suggestions: opt(dir, 'suggestions'),
    community: opt(dir, 'community'),
    antiraidKey: fs.existsSync(path.join(dir, 'src/antiraid.js')) ? 'raid' : null, // Gestion V4 : les autres ont passé leurs protections à Shield
  };
}

const has = (v, prefix) => Object.keys(v).some(k => k.startsWith(prefix));
const hexOf = n => (n == null ? '' : `#${Number(n).toString(16).padStart(6, '0')}`);
const list = x => (Array.isArray(x) ? x : []);
// Copie modifiable d'une clé du store, sans la créer tant que rien n'est enregistré.
const read = (m, gid, key, defaults) => ({ ...structuredClone(defaults), ...structuredClone(m.store.peek(gid, key) || {}) });

// Applique « préfixe.champ » de v sur l'objet, pour les champs donnés. Renvoie true si quelque chose a changé.
function assign(target, v, prefix, keys) {
  let changed = false;
  for (const k of keys) {
    if (!(`${prefix}.${k}` in v)) continue;
    target[k] = v[`${prefix}.${k}`];
    changed = true;
  }
  return changed;
}

// ------------------------------------------------------------------ messages (bienvenue, MP)

const MSG = { type: null, content: '', embed: null, del: 0 };
const JOIN = { enabled: false, dmEnabled: false, channelId: null, msg: MSG, dm: MSG };
const VARS = 'Variables : (user.mention), (user.name), (guild.name), (guild.members)…';

function msgFields(p, msg, delay) {
  const m = { ...MSG, ...(msg || {}) };
  const e = m.embed || {};
  return [
    { key: `${p}.type`, label: 'Style du message', type: 'select', options: [{ value: 'none', label: 'Aucun message' }, { value: 'normal', label: 'Texte simple' }, { value: 'embed', label: 'Embed' }], value: m.type || 'none' },
    ...(delay ? [{ key: `${p}.del`, label: 'Supprimer après (secondes, 0 = jamais)', type: 'number', min: 0, max: 3600, value: Number(m.del) || 0 }] : []),
    { key: `${p}.content`, label: 'Texte simple', type: 'textarea', maxLength: 2000, value: m.content || '', hint: VARS },
    { key: `${p}.title`, label: 'Embed : titre', type: 'text', maxLength: 256, value: e.title || '' },
    { key: `${p}.color`, label: 'Embed : couleur', type: 'color', value: hexOf(e.color) },
    { key: `${p}.description`, label: 'Embed : description', type: 'textarea', maxLength: 4000, value: e.description || '', hint: VARS },
    { key: `${p}.image`, label: 'Embed : grande image (lien)', type: 'text', maxLength: 500, value: e.image || '' },
    { key: `${p}.thumbnail`, label: 'Embed : petite image (lien)', type: 'text', maxLength: 500, value: e.thumbnail || '', placeholder: '(user.avatar)' },
    { key: `${p}.footer`, label: 'Embed : bas de page', type: 'text', maxLength: 300, value: e.footer?.text || '' },
  ];
}

function saveMsg(msg, v, p, label) {
  const m = { ...MSG, ...(msg || {}) };
  if (!has(v, `${p}.`)) return m;
  if (`${p}.type` in v) m.type = v[`${p}.type`] === 'none' ? null : v[`${p}.type`];
  if (`${p}.del` in v) m.del = v[`${p}.del`];
  if (`${p}.content` in v) m.content = v[`${p}.content`];
  const e = { ...(m.embed || {}) };
  let touched = false;
  for (const k of ['title', 'description', 'image', 'thumbnail']) if (`${p}.${k}` in v) { e[k] = v[`${p}.${k}`] || null; touched = true; }
  if (`${p}.color` in v) { e.color = v[`${p}.color`] ? parseInt(v[`${p}.color`].slice(1), 16) : null; touched = true; }
  if (`${p}.footer` in v) { e.footer = v[`${p}.footer`] ? { ...(e.footer || {}), text: v[`${p}.footer`] } : null; touched = true; }
  if (touched) m.embed = e;
  if (m.type === 'normal' && !m.content) throw fail(400, `${label} : écris le texte simple, ou choisis un autre style.`);
  if (m.type === 'embed' && !(m.embed?.title || m.embed?.description || m.embed?.image || m.embed?.thumbnail || m.embed?.footer?.text || m.embed?.author?.name || m.embed?.fields?.length)) {
    throw fail(400, `${label} : l'embed est vide, ajoute au moins un titre ou une description.`);
  }
  return m;
}

// ------------------------------------------------------------------ valeurs par défaut (mêmes que les bots)

const SOUTIEN = { statusEnabled: false, tagEnabled: false, statusRole: null, tagRole: null, messages: [] };
const HONEYPOT = { enabled: false, trapChannelId: null, logChannelId: null, sanction: 'ban' };
const PRISON = { enabled: false, dmEnabled: true, jailChannelId: null, roleId: null, logChannelId: null };
const TV = { categoryId: null, sourceId: null, name: '(user.name)', limit: 0, anywhere: false, panel: false, creatorMove: false, hidden: false, required: [], forbidden: [] };
const TK_SETTINGS = {
  autoclaim: false, closeOnLeave: false, claimButton: true, closeButton: true, transcriptDm: false,
  rating: false, allowLinks: true, allowSpam: true, autoDelete: false, placeholder: 'Fais un choix', defaultCategory: null,
};
const TK_BOOLS = [
  ['claimButton', 'Bouton Claim'], ['closeButton', 'Bouton Fermer'], ['autoclaim', 'Claim automatique au premier message du staff'],
  ['closeOnLeave', 'Fermer si le membre quitte le serveur'], ['transcriptDm', 'Envoyer la transcription en MP'], ['rating', 'Demander une note'],
  ['allowLinks', 'Autoriser les liens'], ['allowSpam', 'Autoriser le spam'], ['autoDelete', 'Supprimer le salon dès la fermeture'],
];
// Réglages que seul le ticketdata.js de certains bots connaît (Gestion) : proposés seulement à eux.
const TK_PLUS = ['manageMenu', 'dmReply', 'maxOpen', 'remindHours', 'closeHours', 'replies'];
const tkPlus = m => TK_PLUS.filter(k => k in (m.ticketdata.SETTINGS || {}));
const heures = h => (h < 48 ? `${h} heures` : `${h / 24} jours`);
const TK_PLUS_FIELDS = {
  maxOpen: { label: 'Tickets ouverts en même temps, par membre', type: 'select', options: [1, 2, 3, 4, 5].map(n => ({ value: String(n), label: n === 1 ? 'Un seul' : `${n} au maximum` })) },
  manageMenu: { label: 'Menu « Gérer » pour l’équipe, dans chaque ticket', type: 'bool' },
  dmReply: { label: 'Prévenir le membre en MP quand l’équipe lui répond', type: 'bool' },
  remindHours: { label: 'Relancer un membre qui ne répond plus', type: 'select', options: [0, 6, 12, 24, 48, 72, 168].map(h => ({ value: String(h), label: h ? `Après ${heures(h)}` : 'Ne pas relancer' })) },
  closeHours: { label: 'Fermer le ticket, s’il ne répond toujours pas', type: 'select', options: [6, 12, 24, 48, 72, 168].map(h => ({ value: String(h), label: `${heures(h)} après la relance` })) },
};
const TK_COLORS = [{ value: 'grey', label: 'Gris' }, { value: 'blue', label: 'Bleu' }, { value: 'green', label: 'Vert' }, { value: 'red', label: 'Rouge' }];
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// ------------------------------------------------------------------ sections

function sections(m, guild) {
  if (!m.store) return [];
  const gid = guild.id;
  const out = [];
  const join = read(m, gid, 'join', JOIN);

  out.push({
    id: 'welcome', group: 'Membres', title: 'Bienvenue',
    desc: 'Message envoyé dans un salon quand un membre arrive.',
    fields: [
      { key: 'join.enabled', label: 'Message de bienvenue activé', type: 'bool', value: Boolean(join.enabled) },
      { key: 'join.channelId', label: 'Salon de bienvenue', type: 'channel', source: 'text', value: join.channelId || null },
      ...msgFields('jm', join.msg, true),
    ],
  }, {
    id: 'welcomedm', group: 'Membres', title: 'Message privé d’arrivée',
    desc: 'Message envoyé en privé à chaque nouveau membre.',
    fields: [{ key: 'join.dmEnabled', label: 'Message privé activé', type: 'bool', value: Boolean(join.dmEnabled) }, ...msgFields('jd', join.dm, false)],
  });

  const so = read(m, gid, 'soutien', SOUTIEN);
  out.push({
    id: 'soutien', group: 'Membres', title: 'Rôle soutien',
    desc: 'Donne un rôle aux membres qui mettent ton texte dans leur statut, ou qui portent le tag du serveur.',
    fields: [
      { key: 'so.statusEnabled', label: 'Rôle pour le statut activé', type: 'bool', value: so.statusEnabled },
      { key: 'so.tagEnabled', label: 'Rôle pour le tag activé', type: 'bool', value: so.tagEnabled },
      { key: 'so.statusRole', label: 'Rôle donné pour le statut', type: 'role', give: true, value: so.statusRole },
      { key: 'so.tagRole', label: 'Rôle donné pour le tag', type: 'role', give: true, value: so.tagRole },
      { key: 'so.messages', label: 'Textes acceptés dans le statut', type: 'lines', maxItems: 25, maxLength: 100, value: list(so.messages), placeholder: '.gg/glowbots' },
    ],
  }, {
    id: 'ghostping', group: 'Membres', title: 'Ghostping à l’arrivée',
    desc: 'Mentionne chaque nouveau membre dans ces salons, puis efface la mention.',
    fields: [{ key: 'gp.channels', label: 'Salons', type: 'channels', value: list(m.store.peek(gid, 'ghostping')?.channels) }],
  });

  if (m.iaping) out.push({
    id: 'iaping', group: 'Membres', title: 'Réponses de l’IA',
    desc: 'Le bot répond avec l’IA quand on le mentionne. Le message écrit au bot, le pseudo et le nom du serveur partent à l’IA, rien d’autre.',
    fields: [{ key: 'iaping.on', label: 'Répondre quand on mentionne le bot', type: 'bool', value: m.iaping.actif(gid) },
      { key: 'iaping.prompt', label: 'Prompt : comment le bot répond', type: 'textarea', maxLength: m.iaping.MAX_PROMPT, value: m.store.peek(gid, 'iaping')?.prompt || '', placeholder: 'Vide = celui par défaut' }],
  });

  if (m.ticketdata && m.tickets) {
    const raw = m.store.peek(gid, 'tickets') || {};
    const s = { ...TK_SETTINGS, ...(raw.settings || {}) };
    const p = raw.panel || {};
    out.push({
      id: 'tickets', group: 'Tickets', title: 'Tickets',
      desc: 'Le message avec lequel les membres ouvrent un ticket.',
      actions: [{ id: 'ticket-publish', label: 'Envoyer le panneau de tickets', hint: 'Enregistre d’abord, puis envoie le panneau dans le salon choisi. L’ancien est remplacé.' }],
      fields: [
        { key: 'tk.panel.channelId', label: 'Salon du panneau', type: 'channel', source: 'text', value: p.channelId || null },
        { key: 'tk.panel.type', label: 'Ouverture', type: 'select', options: [{ value: 'select', label: 'Menu déroulant' }, { value: 'buttons', label: 'Boutons' }], value: p.type === 'buttons' ? 'buttons' : 'select' },
        { key: 'tk.set.placeholder', label: 'Texte du menu', type: 'text', maxLength: 150, value: s.placeholder || '' },
        { key: 'tk.set.defaultCategory', label: 'Catégorie par défaut', type: 'channel', source: 'category', value: s.defaultCategory || null },
        { key: 'tk.panel.claimMode', label: 'Quand un ticket est claim', type: 'select', options: [{ value: 'off', label: 'Ne rien changer' }, { value: 'mute', label: 'Les autres staffs ne peuvent plus écrire' }, { value: 'hide', label: 'Cacher aux autres staffs' }], value: p.claimMode || 'off' },
        { key: 'tk.panel.requiredRoles', label: 'Rôles requis pour ouvrir', type: 'roles', maxItems: 25, value: list(p.requiredRoles) },
        { key: 'tk.panel.forbiddenRoles', label: 'Rôles interdits', type: 'roles', maxItems: 25, value: list(p.forbiddenRoles) },
        ...TK_BOOLS.map(([k, label]) => ({ key: `tk.set.${k}`, label, type: 'bool', value: Boolean(s[k]) })),
        ...tkPlus(m).filter(k => TK_PLUS_FIELDS[k]).map(k => { const f = TK_PLUS_FIELDS[k], v = s[k] ?? m.ticketdata.SETTINGS[k]; return { key: `tk.set.${k}`, ...f, value: f.type === 'bool' ? Boolean(v) : String(v) }; }),
        ...(tkPlus(m).includes('replies') ? [{
          key: 'tk.set.replies', label: 'Réponses toutes faites', type: 'list', maxItems: 25, itemLabel: 'Réponse', addLabel: 'Ajouter une réponse',
          hint: 'L’équipe les envoie depuis le menu « Gérer » d’un ticket. (membre), (staff) et (serveur) sont remplacés.',
          fields: [
            { key: 'name', label: 'Nom', type: 'text', maxLength: 60, required: true, value: '' },
            { key: 'text', label: 'Texte envoyé', type: 'textarea', maxLength: 1500, required: true, value: '' },
          ],
          value: list(s.replies).map(r => ({ name: r.name || '', text: r.text || '' })),
        }] : []),
      ],
    }, {
      id: 'ticketoptions', group: 'Tickets', title: 'Types de tickets',
      desc: 'Chaque type est un choix du panneau. Renvoie le panneau après un changement.',
      fields: [{
        key: 'tk.options', label: 'Types de tickets', type: 'list', maxItems: 25, itemLabel: 'Ticket', addLabel: 'Ajouter un type de ticket',
        fields: [
          { key: 'text', label: 'Nom', type: 'text', maxLength: 80, required: true, value: '' },
          { key: 'description', label: 'Description', type: 'text', maxLength: 100, value: '' },
          { key: 'emoji', label: 'Emoji', type: 'text', maxLength: 80, value: '' },
          { key: 'color', label: 'Couleur du bouton', type: 'select', options: TK_COLORS, value: 'grey' },
          { key: 'category', label: 'Catégorie', type: 'channel', source: 'category', value: null },
          { key: 'logChannel', label: 'Salon des logs', type: 'channel', source: 'text', value: null },
          { key: 'name', label: 'Nom du salon', type: 'text', maxLength: 100, required: true, value: 'ticket-(memberName)', hint: '(memberName), (memberId)' + (tkPlus(m).includes('maxOpen') ? ', (numero)' : '') },
          { key: 'openMessage', label: 'Message d’ouverture', type: 'textarea', maxLength: 2000, value: 'Merci d’avoir contacté le support.\nDécris ton problème, quelqu’un va te répondre.' },
          { key: 'motifs', label: 'Motifs proposés à l’ouverture', type: 'lines', maxItems: 24, maxLength: 100, value: [] },
          ...(tkPlus(m).includes('replies') ? [{ key: 'questions', label: 'Questions posées avant d’ouvrir (4 au plus)', type: 'lines', maxItems: 4, maxLength: 45, value: [] }] : []),
          { key: 'accessRoles', label: 'Rôles du staff', type: 'roles', maxItems: 25, value: [] },
          { key: 'mentionRoles', label: 'Rôles mentionnés', type: 'roles', maxItems: 25, value: [] },
        ],
        value: list(raw.options).map(o => ({
          _id: o.id, text: o.text || '', description: o.description || '', emoji: o.emoji || '', color: o.color || 'grey', category: o.category || null,
          logChannel: o.logChannel || null, name: o.name || '', openMessage: o.openMessage || '', motifs: list(o.motifs), ...(tkPlus(m).includes('replies') && { questions: list(o.questions).map(q => q.label) }), accessRoles: list(o.accessRoles), mentionRoles: list(o.mentionRoles),
        })),
      }],
    });
  }

  const hp = read(m, gid, 'honeypot', HONEYPOT);
  out.push({
    id: 'honeypot', group: 'Protection', title: 'Honeypot',
    desc: 'Toute personne qui écrit dans le salon piège est sanctionnée.',
    fields: [
      { key: 'hp.enabled', label: 'Honeypot activé', type: 'bool', value: hp.enabled },
      { key: 'hp.trapChannelId', label: 'Salon piège', type: 'channel', source: 'text', value: hp.trapChannelId },
      { key: 'hp.logChannelId', label: 'Salon des logs', type: 'channel', source: 'text', value: hp.logChannelId },
      { key: 'hp.sanction', label: 'Sanction', type: 'select', options: [{ value: 'ban', label: 'Bannissement' }, { value: 'kick', label: 'Expulsion' }, { value: 'mute', label: 'Exclusion temporaire (24 h)' }], value: hp.sanction },
    ],
  });
  if (m.antiraidKey) {
    const w = m.store.peek(gid, m.antiraidKey) || {};
    out.push({
      id: 'whitelist', group: 'Protection', title: 'Whitelist antiraid',
      desc: 'Ces personnes ne sont jamais sanctionnées par l’antiraid.',
      fields: [{ key: 'wl', label: 'Identifiants Discord', type: 'lines', maxItems: 100, maxLength: 22, format: 'id', value: list(w.whitelist).map(String) }],
    });
  }
  const pr = read(m, gid, 'prison', PRISON);
  out.push({
    id: 'prison', group: 'Protection', title: 'Prison',
    desc: 'Pour cacher les autres salons au rôle prisonnier, lance la commande prison sur Discord puis « Synchroniser le rôle ».',
    fields: [
      { key: 'pr.enabled', label: 'Prison activée', type: 'bool', value: pr.enabled },
      { key: 'pr.dmEnabled', label: 'Prévenir le prisonnier en MP', type: 'bool', value: pr.dmEnabled },
      { key: 'pr.jailChannelId', label: 'Salon de prison', type: 'channel', source: 'text', value: pr.jailChannelId },
      { key: 'pr.roleId', label: 'Rôle prisonnier', type: 'role', give: true, value: pr.roleId },
      { key: 'pr.logChannelId', label: 'Salon des logs', type: 'channel', source: 'text', value: pr.logChannelId },
    ],
  });

  const tv = read(m, gid, 'tempvoice', TV);
  out.push({
    id: 'tempvoice', group: 'Salons', title: 'Vocaux temporaires',
    desc: 'Rejoindre le salon source crée un vocal personnel, supprimé quand il est vide.',
    fields: [
      { key: 'tv.sourceId', label: 'Salon source', type: 'channel', source: 'voice', value: tv.sourceId },
      { key: 'tv.categoryId', label: 'Catégorie des vocaux créés', type: 'channel', source: 'category', value: tv.categoryId },
      { key: 'tv.name', label: 'Nom des vocaux', type: 'text', maxLength: 100, value: tv.name, hint: '(user.name), (user.tag), (user.id)' },
      { key: 'tv.limit', label: 'Places (0 = sans limite)', type: 'number', min: 0, max: 99, value: Number(tv.limit) || 0 },
      { key: 'tv.panel', label: 'Envoyer le panneau de contrôle dans le vocal', type: 'bool', value: Boolean(tv.panel) },
      { key: 'tv.anywhere', label: 'Commandes dans n’importe quel salon', type: 'bool', value: Boolean(tv.anywhere) },
      { key: 'tv.creatorMove', label: 'Le créateur peut déplacer les membres', type: 'bool', value: Boolean(tv.creatorMove) },
      { key: 'tv.hidden', label: 'Vocaux cachés par défaut', type: 'bool', value: Boolean(tv.hidden) },
      { key: 'tv.required', label: 'Rôles requis', type: 'roles', maxItems: 25, value: list(tv.required) },
      { key: 'tv.forbidden', label: 'Rôles interdits', type: 'roles', maxItems: 25, value: list(tv.forbidden) },
    ],
  }, {
    id: 'compteurs', group: 'Salons', title: 'Compteurs',
    desc: 'Salons renommés tout seuls, environ toutes les 7 minutes.',
    fields: [{
      key: 'cpt', label: 'Compteurs', type: 'list', maxItems: 10, itemLabel: 'Compteur', addLabel: 'Ajouter un compteur',
      fields: [
        { key: 'channelId', label: 'Salon', type: 'channel', source: 'any', required: true, value: null },
        { key: 'text', label: 'Texte', type: 'text', maxLength: 100, required: true, value: 'Membres : (guild.members)', hint: '(guild.members), (guild.online), (guild.boost), (guild.voice)' },
      ],
      value: list(m.store.peek(gid, 'compteurs')?.list).map(c => ({ channelId: c.channelId, text: c.text })),
    }],
  });

  if (m.permissions) {
    const st = m.store.peek(gid, 'perms') || {};
    const np = st.noperm || {};
    out.push({
      id: 'perms', group: 'Permissions', title: 'Niveaux de permission',
      desc: 'Un membre a le niveau le plus haut de ses rôles. Les personnes ajoutées par commande sont gardées.',
      fields: [
        ...LEVELS.map(n => ({ key: `perm.${n}`, label: `Perm ${n}`, type: 'roles', maxItems: 25, value: list(st.grants?.[n]).filter(id => guild.roles.cache.has(id)) })),
      ],
    }, {
      id: 'permcmds', group: 'Permissions', title: 'Accès aux commandes',
      fields: [
        { key: 'perm.public', label: 'Commandes publiques utilisables partout', type: 'bool', value: st.public?.enabled !== false },
        { key: 'perm.blocked', label: 'Salons où le bot ignore les commandes', type: 'channels', value: list(st.blocked) },
        { key: 'perm.mode', label: 'Sans la permission', type: 'select', options: [{ value: 'default', label: 'Message par défaut' }, { value: 'set', label: 'Mon message' }, { value: 'off', label: 'Ne rien répondre' }], value: np.mode || 'default' },
        { key: 'perm.delay', label: 'Effacer ce message après (secondes, 0 = jamais)', type: 'number', min: 0, max: 3600, value: Number(np.delay) || 0 },
        { key: 'perm.message', label: 'Mon message', type: 'textarea', maxLength: 500, value: np.message || '', hint: 'Variables : {user}, {command}' },
        {
          key: 'perm.levels', label: 'Niveau demandé par commande', type: 'list', maxItems: 300, itemLabel: 'Commande', addLabel: 'Choisir le niveau d’une commande', compact: true,
          fields: [
            { key: 'cmd', label: 'Commande', type: 'text', maxLength: 40, required: true, noSpace: true, value: '', placeholder: 'ban' },
            { key: 'level', label: 'Niveau', type: 'select', options: [{ value: '0', label: 'Public' }, ...LEVELS.map(n => ({ value: String(n), label: `Perm ${n}` }))], value: '1' },
          ],
          value: Object.entries(st.levels || {}).sort((a, b) => a[0].localeCompare(b[0])).map(([cmd, level]) => ({ cmd, level: String(level) })),
        },
      ],
    });
  }

  if (m.verify) {
    const c = m.verify.config(gid);
    out.push({
      id: 'verify', group: 'Membres', title: 'Vérification',
      desc: 'Un bouton donne un rôle aux membres qui cliquent.',
      actions: [{ id: 'verify-publish', label: 'Envoyer le bouton de vérification', hint: 'Enregistre d’abord, puis envoie le bouton dans le salon choisi.' }],
      fields: [
        { key: 'vf.enabled', label: 'Vérification activée', type: 'bool', value: Boolean(c.enabled) },
        { key: 'vf.roleId', label: 'Rôle donné', type: 'role', give: true, value: c.roleId },
        { key: 'vf.panelChannelId', label: 'Salon du bouton', type: 'channel', source: 'text', value: c.panelChannelId },
      ],
    });
  }
  if (m.suggestions) {
    const c = m.suggestions.config(gid);
    out.push({
      id: 'suggestions', group: 'Communauté', title: 'Suggestions',
      fields: [
        { key: 'sg.enabled', label: 'Suggestions activées', type: 'bool', value: c.enabled },
        { key: 'sg.channelId', label: 'Salon des suggestions', type: 'channel', source: 'text', value: c.channelId },
      ],
    });
  }
  if (m.community) {
    const D = m.community.DEFAULTS;
    const c = m.store.peek(gid, 'community') || {};
    const b = { ...D.bday, ...(c.bday || {}) };
    const star = { ...D.star, ...(c.star || {}) };
    const bump = { ...D.bump, ...(c.bump || {}) };
    out.push({
      id: 'birthdays', group: 'Communauté', title: 'Anniversaires',
      fields: [
        { key: 'cm.bday.channelId', label: 'Salon des anniversaires', type: 'channel', source: 'text', value: b.channelId, hint: 'Aucun = désactivé.' },
        { key: 'cm.bday.roleId', label: 'Rôle du jour', type: 'role', give: true, value: b.roleId },
        { key: 'cm.bday.hour', label: 'Heure de l’annonce (Paris)', type: 'number', min: 0, max: 23, value: b.hour },
        { key: 'cm.bday.message', label: 'Message', type: 'textarea', maxLength: 500, value: b.message, hint: 'Variables : {user}, {username}, {server}' },
      ],
    }, {
      id: 'starboard', group: 'Communauté', title: 'Starboard',
      desc: 'Recopie les messages les plus aimés dans un salon.',
      fields: [
        { key: 'cm.star.channelId', label: 'Salon du starboard', type: 'channel', source: 'text', value: star.channelId, hint: 'Aucun = désactivé.' },
        { key: 'cm.star.emoji', label: 'Emoji', type: 'text', maxLength: 80, required: true, value: star.emoji },
        { key: 'cm.star.threshold', label: 'Réactions nécessaires', type: 'number', min: 1, max: 100, value: star.threshold },
      ],
    }, {
      id: 'schedules', group: 'Communauté', title: 'Messages programmés',
      fields: [{
        key: 'cm.schedules', label: 'Messages programmés', type: 'list', maxItems: m.community.MAX_SCHEDULES, itemLabel: 'Message', addLabel: 'Ajouter un message',
        fields: [
          { key: 'channelId', label: 'Salon', type: 'channel', source: 'text', required: true, value: null },
          { key: 'every', label: 'Fréquence', type: 'select', options: [{ value: 'jour', label: 'Tous les jours' }, { value: 'semaine', label: 'Toutes les semaines' }, { value: 'heure', label: 'Toutes les heures' }], value: 'jour' },
          { key: 'weekday', label: 'Jour (si chaque semaine)', type: 'select', options: WEEKDAYS.map((label, i) => ({ value: String(i + 1), label })), value: '1' },
          { key: 'hour', label: 'Heure (Paris)', type: 'number', min: 0, max: 23, value: 18 },
          { key: 'minute', label: 'Minute', type: 'number', min: 0, max: 59, value: 0 },
          { key: 'text', label: 'Message', type: 'textarea', maxLength: 2000, required: true, value: '' },
        ],
        value: list(c.schedules).map(s => ({ _id: String(s.id), channelId: s.channelId, every: s.every, weekday: String(s.weekday || 1), hour: s.hour ?? 0, minute: s.minute ?? 0, text: s.text })),
      }],
    }, {
      id: 'youtube', group: 'Communauté', title: 'Alertes YouTube',
      fields: [{
        key: 'cm.yt', label: 'Chaînes suivies', type: 'list', maxItems: m.community.MAX_YT, itemLabel: 'Chaîne', addLabel: 'Ajouter une chaîne',
        fields: [
          { key: 'name', label: 'Lien ou @pseudo de la chaîne', type: 'text', maxLength: 200, required: true, value: '', placeholder: '@pseudo' },
          { key: 'channelId', label: 'Salon des alertes', type: 'channel', source: 'text', required: true, value: null },
          { key: 'roleId', label: 'Rôle mentionné', type: 'role', value: null },
        ],
        value: list(c.yt).map(y => ({ _id: `${y.ytId}:${y.channelId}`, name: y.name || y.ytId, channelId: y.channelId, roleId: y.roleId || null })),
      }],
    }, {
      id: 'bump', group: 'Communauté', title: 'Rappel de bump',
      desc: 'Prévient quand le serveur peut être remonté sur Disboard.',
      fields: [
        { key: 'cm.bump.channelId', label: 'Salon du rappel', type: 'channel', source: 'text', value: bump.channelId, hint: 'Aucun = désactivé.' },
        { key: 'cm.bump.roleId', label: 'Rôle mentionné', type: 'role', value: bump.roleId },
      ],
    });
  }
  return out;
}

// ------------------------------------------------------------------ enregistrement

async function save(m, guild, v) {
  if (!m.store) return;
  const gid = guild.id;
  const set = (key, value) => m.store.set(gid, key, value);

  // Tout ce qui peut être refusé est vérifié avant la première écriture.
  let join = null;
  if (has(v, 'join.') || has(v, 'jm.') || has(v, 'jd.')) {
    join = read(m, gid, 'join', JOIN);
    assign(join, v, 'join', ['enabled', 'channelId', 'dmEnabled']);
    join.msg = saveMsg(join.msg, v, 'jm', 'Bienvenue');
    join.dm = saveMsg(join.dm, v, 'jd', 'Message privé');
    if (v['join.enabled'] && !join.channelId) throw fail(400, 'Choisis le salon de bienvenue avant de l’activer.');
  }
  let hp = null;
  if (has(v, 'hp.')) {
    hp = read(m, gid, 'honeypot', HONEYPOT);
    assign(hp, v, 'hp', ['enabled', 'trapChannelId', 'logChannelId', 'sanction']);
    if (hp.enabled && !hp.trapChannelId) throw fail(400, 'Choisis le salon piège avant d’activer le honeypot.');
    if (hp.trapChannelId && hp.trapChannelId === hp.logChannelId) throw fail(400, 'Le salon piège et le salon des logs doivent être différents.');
  }
  let options = null;
  if ('tk.options' in v) {
    const old = new Map(list(m.store.peek(gid, 'tickets')?.options).map(o => [o.id, o]));
    options = v['tk.options'].map(({ _id, ...o }) => {
      if (o.emoji) {
        const fixed = m.ticketdata.fixEmoji ? m.ticketdata.fixEmoji(o.emoji) : (m.ticketdata.validEmoji(o.emoji) ? o.emoji : null);
        if (!fixed) throw fail(400, `Emoji invalide pour « ${o.text} ».`);
        o.emoji = fixed;
      }
      const avant = old.get(_id) || m.ticketdata.newOption();
      // Une question déjà réglée sur Discord garde sa longueur et son côté obligatoire.
      if (o.questions) o.questions = o.questions.slice(0, 4).map(label => list(avant.questions).find(q => q.label === label) || { label, long: true, need: true });
      return { ...avant, ...o, emoji: o.emoji || null };
    });
  }
  if ('cpt' in v && new Set(v.cpt.map(c => c.channelId)).size !== v.cpt.length) throw fail(400, 'Deux compteurs utilisent le même salon.');
  if ('perm.levels' in v) {
    for (const x of v['perm.levels']) {
      x.cmd = x.cmd.toLowerCase();
      if (!m.permissions.isKnownCommand(x.cmd)) throw fail(400, `La commande « ${x.cmd} » n’existe pas.`);
    }
  }
  let yt = null;
  if ('cm.yt' in v) {
    const old = new Map(list(m.store.peek(gid, 'community')?.yt).map(y => [`${y.ytId}:${y.channelId}`, y]));
    yt = [];
    for (const { _id, name, channelId, roleId } of v['cm.yt']) {
      const cur = old.get(_id);
      let ch = cur && (cur.name || cur.ytId) === name ? cur : null;
      if (!ch) ch = await m.community.resolveYouTube(name);
      if (!ch) throw fail(400, `Chaîne YouTube introuvable : ${name}`);
      if (yt.some(y => y.ytId === ch.ytId && y.channelId === channelId)) throw fail(400, `La chaîne ${ch.name} est déjà suivie dans ce salon.`);
      yt.push({ ytId: ch.ytId, name: ch.name, last: ch.last || null, channelId, roleId });
    }
  }

  if (join) set('join', join);
  if (hp) set('honeypot', hp);
  if (has(v, 'so.')) {
    const s = read(m, gid, 'soutien', SOUTIEN);
    assign(s, v, 'so', Object.keys(SOUTIEN));
    set('soutien', s);
    try { m.soutien?.start?.(guild.client); } catch {}
  }
  if ('gp.channels' in v) set('ghostping', { ...(m.store.peek(gid, 'ghostping') || {}), channels: v['gp.channels'] });
  if (has(v, 'pr.')) {
    const s = read(m, gid, 'prison', PRISON);
    assign(s, v, 'pr', Object.keys(PRISON));
    set('prison', s);
  }
  if (has(v, 'tv.')) {
    const s = read(m, gid, 'tempvoice', TV);
    assign(s, v, 'tv', Object.keys(TV));
    if (!s.name) s.name = TV.name;
    set('tempvoice', s);
  }
  if ('wl' in v && m.antiraidKey) set(m.antiraidKey, { ...(m.store.peek(gid, m.antiraidKey) || {}), whitelist: v.wl });
  if ('iaping.on' in v) m.iaping.regle(gid, { on: Boolean(v['iaping.on']) });
  if ('iaping.prompt' in v) { m.iaping.regle(gid, { prompt: String(v['iaping.prompt'] || '').trim() }); m.iaping.oublie(gid); }
  if (has(v, 'tk.')) {
    const d = m.ticketdata.get(gid);
    assign(d.settings, v, 'tk.set', [...Object.keys(TK_SETTINGS), ...tkPlus(m)]);
    for (const k of ['maxOpen', 'remindHours', 'closeHours']) if (k in d.settings) d.settings[k] = Number(d.settings[k]);
    assign(d.panel, v, 'tk.panel', ['channelId', 'type', 'claimMode', 'requiredRoles', 'forbiddenRoles']);
    if (options) d.options = options;
    m.ticketdata.save();
  }
  if ('cpt' in v) {
    set('compteurs', { list: v.cpt });
    if (v.cpt.length) Promise.resolve(m.compteur?.refresh?.(guild)).catch(e => console.error('[panel] compteurs :', e.message));
  }
  if (has(v, 'perm.')) {
    const st = m.permissions.state(gid);
    for (const n of LEVELS) {
      if (!(`perm.${n}` in v)) continue;
      // Les personnes (pas des rôles) ajoutées par commande restent.
      st.grants[n] = [...list(st.grants[n]).filter(id => !guild.roles.cache.has(id)), ...v[`perm.${n}`]];
    }
    if ('perm.public' in v) st.public.enabled = v['perm.public'];
    if ('perm.blocked' in v) st.blocked = v['perm.blocked'];
    if ('perm.levels' in v) st.levels = Object.fromEntries(v['perm.levels'].map(x => [x.cmd, Number(x.level)]));
    assign(st.noperm, v, 'perm', ['mode', 'delay', 'message']);
    m.permissions.save();
  }
  if (has(v, 'vf.')) {
    const patch = {};
    assign(patch, v, 'vf', ['enabled', 'roleId', 'panelChannelId']);
    m.verify.setConfig(gid, patch);
  }
  if (has(v, 'sg.')) {
    const patch = {};
    assign(patch, v, 'sg', ['enabled', 'channelId']);
    m.suggestions.setConfig(gid, patch);
  }
  if (has(v, 'cm.')) {
    const c = m.community.cfg(gid);
    assign(c.bday, v, 'cm.bday', ['channelId', 'roleId', 'hour', 'message']);
    assign(c.star, v, 'cm.star', ['channelId', 'emoji', 'threshold']);
    assign(c.bump, v, 'cm.bump', ['channelId', 'roleId']);
    if (!c.bday.message) c.bday.message = m.community.DEFAULTS.bday.message;
    if (yt) c.yt = yt;
    if ('cm.schedules' in v) {
      c.schedules = v['cm.schedules'].map(({ _id, ...s }) => {
        const id = c.schedules.find(o => String(o.id) === _id)?.id ?? Math.random().toString(36).slice(2, 8);
        const item = { ...s, id, weekday: Number(s.weekday) };
        item.next = m.community.nextRun(item);
        return item;
      });
    }
    m.community.save();
  }
}

// ------------------------------------------------------------------ boutons qui envoient un message

async function sendTo(guild, channelId, payload) {
  const ch = guild.channels.cache.get(channelId);
  if (!ch?.isTextBased?.()) throw fail(400, 'Choisis d’abord le salon, puis enregistre.');
  try { return await ch.send(payload); } catch (e) { throw fail(400, `Envoi impossible dans #${ch.name} : ${e.message}`); }
}

async function action(m, guild, id) {
  if (id === 'ticket-publish' && m.tickets && m.ticketdata) {
    const d = m.ticketdata.get(guild.id);
    if (!d.options.length) throw fail(400, 'Ajoute au moins un type de ticket avant d’envoyer le panneau.');
    if (d.panel.mode === 'message') throw fail(400, 'Ce panneau est posé sur un message existant : renvoie-le avec la commande ticket sur Discord.');
    const sent = await sendTo(guild, d.panel.channelId, m.tickets.panelPayload(d));
    const old = d.panel.sent;
    d.panel.sent = { channelId: d.panel.channelId, messageId: sent.id };
    m.ticketdata.save();
    if (old && old.messageId !== sent.id) {
      const msg = await guild.channels.cache.get(old.channelId)?.messages?.fetch(old.messageId).catch(() => null);
      if (msg) await msg.delete().catch(() => {});
    }
    return 'Panneau de tickets envoyé.';
  }
  if (id === 'verify-publish' && m.verify) {
    const c = m.verify.config(guild.id);
    if (!c.enabled || !c.roleId) throw fail(400, 'Active la vérification et choisis le rôle, puis enregistre.');
    const sent = await sendTo(guild, c.panelChannelId, m.verify.renderPanel(guild));
    m.verify.setConfig(guild.id, { panelMessageId: sent.id });
    return 'Bouton de vérification envoyé.';
  }
  throw fail(404, 'Action inconnue.');
}

module.exports = { load, sections, save, action };
