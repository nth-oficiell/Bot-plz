const store = require('./store');

const KEY = 'autorole';

async function onJoin(member) {
  if (!member || member.user.bot) return;
  const cfg = store.peek(member.guild.id, KEY);
  const roles = Array.isArray(cfg?.roles) ? cfg.roles : [];
  if (!roles.length) return;
  const me = member.guild.members.me;
  if (!me?.permissions.has('ManageRoles')) return;
  for (const id of roles) {
    const role = member.guild.roles.cache.get(id);
    if (!role || role.managed || !role.editable || member.roles.cache.has(id)) continue;
    await member.roles.add(role, 'Autorole').catch(() => {});
  }
}

module.exports = { KEY, onJoin };
