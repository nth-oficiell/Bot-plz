const { Events } = require('discord.js');
const senders = require('../src/senders');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`[Multibot] Connecté en tant que ${client?.user?.tag || 'bot'}`);
    try {
      // Adopte le client principal si son token est enregistre comme bot emetteur (pas de 2e connexion).
      senders.adopt(client);
    } catch (e) {
      console.error('[Multibot] adoption du bot principal :', e?.message || e);
    }
    try {
      // Reconnecte au demarrage les bots emetteurs deja enregistres, sans attendre l'ouverture d'un panneau.
      await senders.ensureLoaded();
    } catch (e) {
      console.error('[Multibot] connexion des bots émetteurs :', e?.message || e);
    }
  },
};
