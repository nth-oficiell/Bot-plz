const protections = require('../src/utils/protections');

module.exports = {
  name: 'clientReady',
  async execute(client) {
    require('../src/utils/raiddoux').restore(client); // un raid en cours pendant un redémarrage se termine quand même
    // Après le démarrage de tous les bots : la reprise des réglages de Gestion a besoin qu’il soit en ligne.
    setTimeout(() => { for (const guild of client.guilds.cache.values()) protections.warm(guild).catch((e) => console.error('[protections]', e)); }, 30000).unref?.();
  },
};
