const { Events } = require('discord.js');
const tracker = require('../src/tracker');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    tracker.start(client);
    // Fonds des images prêts à l'avance, un serveur après l'autre.
    (async () => { for (const g of client.guilds.cache.values()) await require('../src/render').warm(g).catch(() => {}); })();
    // Pour compter les humains et les bots dans S?t.
    for (const g of client.guilds.cache.values()) if (g.memberCount <= 5000) g.members.fetch().catch(() => {});
  },
};
