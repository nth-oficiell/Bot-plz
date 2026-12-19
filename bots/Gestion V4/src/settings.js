const store = require('./store');
const botconfig = require('./botconfig');

const GLOBAL = 'global';
const defaultPrefix = () => botconfig.get().prefix || '+';

function getPrefix(guildId) {
  const value = guildId ? store.peek(guildId, 'prefix')?.value : null;
  return typeof value === 'string' && value ? value : defaultPrefix();
}

function setPrefix(guildId, value) {
  store.set(guildId, 'prefix', { value });
}

function resetPrefix(guildId) {
  store.set(guildId, 'prefix', { value: null });
}

function ownerIds() {
  const cfg = botconfig.get();
  return [cfg.ownerId, ...(Array.isArray(cfg.ownerIds) ? cfg.ownerIds : [])].filter(Boolean).map(String);
}

function extraOwners() {
  const c = store.peek(GLOBAL, 'owners');
  return Array.isArray(c?.ids) ? c.ids.map(String) : [];
}

function isRootOwner(user) {
  return !!user && String(botconfig.get().ownerId || '') === user.id;
}

function isOwner(user) {
  if (!user) return false;
  return ownerIds().includes(String(user.id)) || extraOwners().includes(String(user.id));
}

function addOwner(id, by) {
  const ids = extraOwners();
  if (ids.includes(id)) return false;
  ids.push(id);
  store.set(GLOBAL, 'owners', { ids, addedBy: by || null, updatedAt: Date.now() });
  return true;
}

function removeOwner(id) {
  if (ownerIds().includes(id)) return false;
  const ids = extraOwners();
  if (!ids.includes(id)) return false;
  store.set(GLOBAL, 'owners', { ids: ids.filter(x => x !== id), updatedAt: Date.now() });
  return true;
}

function buyerList() {
  const c = store.peek(GLOBAL, 'buyers');
  return Array.isArray(c?.users) ? c.users : [];
}

function isBuyer(user) {
  return !!user && buyerList().some(b => b.id === user.id);
}

function addBuyer(entry) {
  const users = buyerList().slice();
  if (users.some(b => b.id === entry.id)) return false;
  users.push(entry);
  store.set(GLOBAL, 'buyers', { users });
  return true;
}

function removeBuyer(id) {
  const users = buyerList();
  if (!users.some(b => b.id === id)) return false;
  store.set(GLOBAL, 'buyers', { users: users.filter(b => b.id !== id) });
  return true;
}

function clearBuyers() {
  store.set(GLOBAL, 'buyers', { users: [] });
}

function maintenance() {
  const m = store.peek(GLOBAL, 'maintenance');
  return { enabled: !!m?.enabled, message: m?.message || 'Le bot est en maintenance.' };
}

function setMaintenance(enabled, message) {
  store.set(GLOBAL, 'maintenance', { enabled: !!enabled, message: message || 'Le bot est en maintenance.', at: Date.now() });
}

module.exports = {
  GLOBAL, defaultPrefix, getPrefix, setPrefix, resetPrefix,
  ownerIds, extraOwners, isRootOwner, isOwner, addOwner, removeOwner,
  buyerList, isBuyer, addBuyer, removeBuyer, clearBuyers,
  maintenance, setMaintenance
};
