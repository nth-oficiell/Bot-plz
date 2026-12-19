// Configuration du Bot Manager (NexStudio)
// Ce fichier est ignore par Git sur une installation locale : gardez vos propres valeurs.
// Les prix des produits sont dans "prices" : le nom doit etre exactement le meme que le dossier dans bots/.

module.exports = {
  // Bot manager
  token: '',
  ownerIds: [],
  guildId: '',
  clientRoleId: '',
  staffRoleId: '',

  brand: 'NexStudio',
  botsFolder: 'bots',
  buyerFolder: 'Buyer',

  channels: {
    avis: '',
    paiement: '',
    ticketLogs: '',
  },

  // Durees proposees dans la boutique (en mois)
  durations: [
    { months: 1, label: '1 mois' },
    { months: 3, label: '3 mois' },
    { months: 6, label: '6 mois' },
    { months: 12, label: '12 mois' },
  ],

  // Moyens de paiement (id libre, label affiche)
  paymentMethods: [
    { id: 'paypal', label: 'PayPal' },
    { id: 'iban', label: 'Virement / IBAN' },
  ],

  maxBotsPerOrder: 3,

  // Prix par produit et par duree (en euros)
  prices: {
    'Gestion': { 1: 5, 3: 12, 6: 20, 12: 35 },
    'Gestion V4': { 1: 5, 3: 12, 6: 20, 12: 35 },
    'Shield': { 1: 4, 3: 10, 6: 16, 12: 28 },
    'Giveaway': { 1: 3, 3: 8, 6: 14, 12: 24 },
    'Sanction': { 1: 4, 3: 10, 6: 16, 12: 28 },
    'Blacklist': { 1: 3, 3: 8, 6: 14, 12: 24 },
    'Voice Master': { 1: 3, 3: 8, 6: 14, 12: 24 },
    'OAuth2 Restore': { 1: 4, 3: 10, 6: 16, 12: 28 },
  },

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
