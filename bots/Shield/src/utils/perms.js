const db = require('./db');
const botconfig = require('./botconfig');
const RANKS = ['Membre', 'Autorisé', 'Owner', 'Système'];

const isEnvSystem = (id) => botconfig.systemIds().includes(id);
const isSystem = (id) => isEnvSystem(id) || db.systems().includes(id);

function rank(member) {
  const g = db.guild(member.guild.id);
  if (isSystem(member.id)) return 3;
  if (member.id === member.guild.ownerId || g.owners.includes(member.id)) return 2;
  const roles = [...g.perms.protection, ...g.perms.blacklist];
  if (roles.some((r) => member.roles.cache.has(r))) return 1;
  return 0;
}

function hasAccess(access, member) {
  if (!access || access === 'public') return true;
  const r = rank(member);
  if (access === 'system') return r >= 3;
  if (access === 'owner') return r >= 2;
  if (r >= 2) return true;
  const g = db.guild(member.guild.id);
  const list = access === 'protection' ? g.perms.protection : access === 'blacklist' ? g.perms.blacklist : [];
  return list.some((id) => member.roles.cache.has(id));
}

module.exports = { rank, hasAccess, isSystem, isEnvSystem, RANKS };
