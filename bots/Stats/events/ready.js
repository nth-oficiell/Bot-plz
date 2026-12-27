const { Events } = require('discord.js');
const tracker = require('../src/tracker');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    tracker.start(client);
    // Fonds des images prêts à l'avance, un serveur après l'autre, une fois tous les bots démarrés.
    setTimeout(async () => {
      const { warm, BACKS } = require('../src/render');
      for (const g of [...client.guilds.cache.values()].sort((a, b) => b.memberCount - a.memberCount).slice(0, BACKS)) {
        if (client.ws.destroyed) return;
        await warm(g).catch(() => {});
      }
    }, 8000).unref();
    // Pour compter les humains et les bots dans S?t.
    for (const g of client.guilds.cache.values()) if (g.memberCount <= 5000) g.members.fetch().catch(() => {});
  },
};
