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

module.exports = { defaultPrefix, getPrefix, setPrefix, resetPrefix };
