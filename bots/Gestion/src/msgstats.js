const store = require('./store');

// Nombre de messages envoyés, par serveur et par membre (indépendant du système de niveaux).
const KEY = 'msgstats';
let saveTimer = null;

function onMessage(message) {
  if (!message.guild || !message.author || message.author.bot || message.webhookId || message.system) return;
  const s = store.get(message.guild.id, KEY, { users: {}, since: Date.now() });
  s.users[message.author.id] = (s.users[message.author.id] || 0) + 1;
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; store.save(); }, 30000);
}

const totals = guildId => store.peek(guildId, KEY)?.users || {};

module.exports = { onMessage, totals };
