const store = require('./store');
const botconfig = require('./botconfig');

function storedPrefix(raw) {
  const value = typeof raw === 'string' ? raw : raw?.value;
  return typeof value === 'string' && value.length ? value : null;
}

function defaultPrefix() {
  return botconfig.get().prefix || '+';
}

function getPrefix(guildId) {
  const guildValue = guildId ? storedPrefix(store.peek(guildId, 'prefix')) : null;
  return guildValue || defaultPrefix();
}

function setPrefix(guildId, value) {
  store.set(guildId, 'prefix', { value });
}

function resetPrefix(guildId) {
  store.set(guildId, 'prefix', { value: null });
}

// Les messages d'aide sont écrits avec « + » : on met le vrai préfixe du serveur à la place.
function withPrefix(text, guildIdOrPrefix) {
  if (typeof text !== 'string') return text;
  const p = /^\d{15,22}$/.test(String(guildIdOrPrefix || '')) ? getPrefix(guildIdOrPrefix) : (guildIdOrPrefix || defaultPrefix());
  return p === '+' ? text : text.replace(/`\+(?=[a-z])/gi, () => '`' + p);
}

module.exports = { defaultPrefix, getPrefix, setPrefix, resetPrefix, withPrefix };
