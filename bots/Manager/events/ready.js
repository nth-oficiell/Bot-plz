const { Events } = require('discord.js');
const runner = require('../src/runner');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    try {
      await runner.startAll();
    } catch (e) {
      console.error('[manager] démarrage des bots clients :', e);
    }
    if (client.__managerDestroyHooked) return;
    client.__managerDestroyHooked = true;
    const timer = setInterval(() => {
      try { runner.sweep(); } catch {}
    }, 60000);
    if (timer.unref) timer.unref();
    const original = client.destroy.bind(client);
    client.destroy = () => {
      try { clearInterval(timer); } catch {}
      try { runner.stopAll(); } catch (e) { console.error('[manager] nettoyage :', e.message); }
      return original();
    };
  },
};
