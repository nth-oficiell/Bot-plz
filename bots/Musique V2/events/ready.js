const { Events } = require('discord.js');
const music = require('../src/music');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    // Connecte Lavalink (nodes de config.js ou serveurs publics) des que le bot est pret.
    try {
      music.attach(client);
    } catch (e) {
      console.error('[musique] Lavalink :', e.message);
    }
    // Libere les players et les connexions Lavalink quand le manager arrete le bot.
    if (client.__musiqueDestroyHooked) return;
    client.__musiqueDestroyHooked = true;
    const original = client.destroy.bind(client);
    client.destroy = () => {
      try { music.cleanupAll(); } catch (e) { console.error('[musique] nettoyage :', e.message); }
      return original();
    };
  },
};
