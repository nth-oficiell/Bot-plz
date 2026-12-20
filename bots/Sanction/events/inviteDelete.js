const { Events } = require('discord.js');
const invites = require('../utils/invites');

module.exports = {
  name: Events.InviteDelete,
  execute(invite) {
    try {
      invites.onInviteDelete(invite);
    } catch (e) {
      console.error('[sanction] invitation (suppression) :', e.message);
    }
  }
};
