const { Events } = require('discord.js');
const invites = require('../utils/invites');

module.exports = {
  name: Events.InviteCreate,
  execute(invite) {
    try {
      invites.onInviteCreate(invite);
    } catch (e) {
      console.error('[sanction] invitation (creation) :', e.message);
    }
  }
};
