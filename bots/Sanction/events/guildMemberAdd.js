const { Events } = require('discord.js');
const invites = require('../utils/invites');

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    try {
      await invites.onMemberAdd(member);
    } catch (e) {
      console.error('[sanction] invitation (arrivee) :', e.message);
    }
  }
};
