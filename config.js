// Configuration du Bot Manager (Glow Bots)
// Ce fichier est ignore par Git sur une installation locale : gardez vos propres valeurs.
// Les prix des produits sont dans "prices" : le nom doit etre exactement le meme que le dossier dans bots/.

module.exports = {
  // Bot manager
  token: '',
  // Depot GitHub prive : token GitHub en lecture seule (fine-grained, « Contents: Read-only » sur Bot-plz).
  // Ne mets jamais ce fichier rempli sur GitHub.
  githubToken: '',
  ownerIds: [],
  guildId: '',
  clientRoleId: '',
  staffRoleId: '',

  brand: 'Glow Bots',
  botsFolder: 'bots',
  buyerFolder: 'Buyer',

  // Panneau web de gestion des bots (site servi par le manager sur l'IP de l'hebergeur).
  // Connexion avec Discord (OAuth2, application du bot manager) : aucun secret n'est necessaire (PKCE).
  webPanel: {
    enabled: true,
    port: 0, // 0 = port de l'hebergeur (SERVER_PORT/PORT) sinon 3000
    publicUrl: '', // ex. http://1.2.3.4:3000 (optionnel)
    clientId: '', // vide = ID de l'application du bot manager
    clientSecret: '', // optionnel : jamais requis (la connexion utilise PKCE sans secret)
    redirectUri: '', // vide = relais HTTPS du depot (docs/oauth.html)
    relayUrl: '', // vide = https://nth-oficiell.github.io/Bot-plz/oauth.html
  },

  channels: {
    avis: '',
    paiement: '1585332454640852992',
    ticketLogs: '',
    // Salon du journal d'erreurs des bots clients et du manager (optionnel).
    errors: '',
    // Salon des logs GitHub : pulls (/sync et demarrage), push, pull requests, branches, issues, releases.
    // Mettre une chaine vide pour desactiver.
    github: '1583892425305358366',
    // Salon où le manager annonce chaque mise à jour des bots (vide : pas d'annonce).
    updates: '1585065921628864644',
  },
  // Role mentionne dans ces annonces (vide : personne).
  updatesRoleId: '1582773516674269224',

  // Forum de support : message automatique a chaque nouveau post
  support: {
    forumId: '1585274015407276164',
    helperRoleId: '1582773436651151451',
  },

  // Durees proposees dans la boutique (en mois)
  durations: [
    { months: 1, label: '1 mois' },
    { months: 2, label: '2 mois' },
    { months: 3, label: '3 mois' },
    { months: 6, label: '6 mois' },
    { months: 12, label: '1 an' },
  ],

  // Moyens de paiement (id libre, label affiche)
  paymentMethods: [
    { id: 'paypal', label: 'PayPal', link: 'https://paypal.me/darkvalor256' },
    { id: 'iban', label: 'Virement / IBAN' },
  ],

  maxBotsPerOrder: 3,

  // Prix par produit et par duree (en euros)
  prices: {
    'Gestion': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Gestion publique': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Shield': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Giveaway': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Blacklist': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Voice Master': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Sanction': { 1: 1.5, 2: 3, 3: 4.5, 6: 9, 12: 18 },
    'Stats': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Tribunal': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Games': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Musique': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Musique V2': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Everyone': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Dmall': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Boost': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Manager': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Raid': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Coin': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
    'Event': { 1: 1, 2: 2, 3: 3, 6: 6, 12: 12 },
  },

  // Emojis perso devant les titres, les boutons et les menus de tous les bots (false : aucun).
  decor: true,

  emojis: {
    title: '🛠️',
    crown: '👑',
    gear: '⚙️',
    back: '⬅️',
    invite: '📨',
    on: '🟢',
    off: '🔴',
    start: '▶️',
    restart: '🔄',
    stop: '⏹️',
    link: '🔗',
    cart: '🛒',
    renew: '♻️',
    update: '⬆️',
    status: '📝',
    token: '🔑',
    add: '➕',
    trash: '🗑️',
    minus: '➖',
    error: '❌',
    success: '✅',
  },

  faq: [
    { q: 'Comment acheter un bot ?', a: 'Ouvre le panneau de la boutique et ajoute un bot au panier.' },
    { q: 'Comment recevoir mon bot ?', a: 'Apres paiement, enregistre ton token avec `/changetoken` pour demarrer le bot.' },
  ],

  ticket: {
    maxOpenPerUser: 1,
    faq: {},
  },

  stream: { enabled: true, url: 'https://www.twitch.tv/airoytb' },

  tokenGuideUrl: 'https://discord.com/developers/applications',
  tutorialUrl: '',
};
