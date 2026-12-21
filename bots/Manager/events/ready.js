const { Events } = require('discord.js');
const runner = require('../src/runner');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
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
    if (client.__managerDestroyHooked) return;
    client.__managerDestroyHooked = true;
    const timer = setInterval(() => {
      try { runner.sweep(); } catch {}
      runner.syncTemplates().catch(e => console.error('[manager] mise à jour des modèles :', e.message));
    }, runner.TEMPLATE_CHECK_MS);
    if (timer.unref) timer.unref();
    const original = client.destroy.bind(client);
    client.destroy = () => {
      try { clearInterval(timer); } catch {}
      try { runner.stopAll(); } catch (e) { console.error('[manager] nettoyage :', e.message); }
      return original();
    };
  },
};
