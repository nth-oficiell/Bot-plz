const { Events } = require('discord.js');

// Charge les membres au démarrage : sans ça, le boost d'un membre absent du cache n'est pas détecté.
module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    for (const guild of client.guilds.cache.values()) {
      await guild.members.fetch().catch(e => console.warn('[boost] membres non chargés :', e.message));
    }
  }
};
