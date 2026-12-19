const config = require('../config');

function isStaff(member, user) {
  if (config.ownerIds.includes(user.id)) return true;
  if (config.staffRoleId) return !!member?.roles?.cache?.has(config.staffRoleId);
  return !!member?.permissions?.has('ManageGuild');
}

module.exports = { isStaff };
