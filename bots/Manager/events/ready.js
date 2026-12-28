const { Events } = require('discord.js');
const runner = require('../src/runner');
const rappel = require('../src/rappel');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    if (client.__managerDestroyHooked) return;
    client.__managerDestroyHooked = true;
    // Avant de lancer les bots : sinon un arrêt pendant le démarrage laissait les bots clients tourner tout seuls.
    let timer = null, reminder = null;
    const original = client.destroy.bind(client);
    client.destroy = () => {
      clearInterval(timer);
      clearInterval(reminder);
      try { runner.stopAll(); } catch (e) { console.error('[manager] nettoyage :', e.message); }
      return original();
    };
    // Met d'abord a jour les copies deja presentes avec les derniers modeles, puis lance les bots actifs.
    try {
      await runner.syncTemplates({ force: true });
    } catch (e) {
      console.error('[manager] mise à jour des modèles :', e);
    }
    try {
      await runner.startAll();
    } catch (e) {
      console.error('[manager] démarrage des bots clients :', e);
    }
    if (client.ws.destroyed) return;
    timer = setInterval(() => {
      try { runner.sweep(); } catch {}
      runner.syncTemplates().catch(e => console.error('[manager] mise à jour des modèles :', e.message));
    }, runner.TEMPLATE_CHECK_MS);
    if (timer.unref) timer.unref();
    // Fin proche ou arrivée : un message privé au membre.
    const remind = () => rappel.tick(client).catch(e => console.error('[manager] rappels :', e.message));
    remind();
    reminder = setInterval(remind, rappel.EVERY_MS);
    if (reminder.unref) reminder.unref();
  },
};
