const { Events } = require('discord.js');
const invites = require('../utils/invites');

module.exports = {
  name: Events.GuildMemberRemove,
  execute(member) {
    try {
      invites.onMemberRemove(member);
    } catch (e) {
      console.error('[sanction] invitation (depart) :', e.message);
    }
  }
};
