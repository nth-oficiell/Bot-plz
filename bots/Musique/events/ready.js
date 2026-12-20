const { Events } = require('discord.js');
const music = require('../src/music');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    // Libere les connexions vocales et les processus yt-dlp quand le manager arrete le bot.
    if (client.__musiqueDestroyHooked) return;
    client.__musiqueDestroyHooked = true;
    const original = client.destroy.bind(client);
    client.destroy = () => {
      try { music.cleanupAll(); } catch (e) { console.error('[musique] nettoyage :', e.message); }
      return original();
    };
  },
};
