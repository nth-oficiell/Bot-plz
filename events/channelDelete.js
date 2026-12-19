const { Events } = require('discord.js');
const { data, save } = require('../utils/db');

module.exports = {
  name: Events.ChannelDelete,
  execute(channel) {
    let changed = false;
    if (data.tickets?.[channel.id]) { delete data.tickets[channel.id]; changed = true; }
    const s = data.settings?.[channel.guildId];
    if (s?.ticketCategory === channel.id) { delete s.ticketCategory; changed = true; }
    if (changed) save();
  }
};
