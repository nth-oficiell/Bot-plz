const { Events } = require('discord.js');
const web = require('../src/web');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client, sub) {
    // Ferme le serveur web quand le manager arrete ou redemarre le bot (libere le port).
    if (!client.__oauth2RestoreDestroyHooked) {
      client.__oauth2RestoreDestroyHooked = true;
      const original = client.destroy.bind(client);
      client.destroy = () => {
        try { web.stop(sub); } catch (e) { console.error('[oauth2-restore] arret serveur web :', e.message); }
        return original();
      };
    }
    web.start(sub, client);
  }
};
