const { Events } = require('discord.js');
const tracker = require('../src/tracker');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    tracker.start(client);
    // Pour compter les humains et les bots dans S?t.
    for (const g of client.guilds.cache.values()) if (g.memberCount <= 5000) g.members.fetch().catch(() => {});
  },
};
