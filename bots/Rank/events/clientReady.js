const { Events } = require('discord.js');
const store = require('../src/store');
const ranks = require('../src/ranks');
const reglages = require('../src/reglages');
const annonces = require('../src/annonces');

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    for (const g of client.guilds.cache.values()) reglages.sweep(g);
    let busy = false;
    const tick = async () => {
      if (busy || !client.isReady()) return;
      busy = true;
      try { await ranks.tick(client); } catch (e) { console.error('[rank] rangs temporaires', e); } finally { busy = false; }
    };
    setInterval(tick, 30000).unref?.();
    tick();
    // La liste du staff, une fois tous les bots démarrés : des rôles ont pu changer pendant l'arrêt.
    setTimeout(async () => {
      for (const g of client.guilds.cache.values()) {
        if (!store.get(g.id).board) continue;
        await g.members.fetch().catch(() => {});
        await annonces.update(g).catch(e => console.warn('[rank] liste', e.message));
      }
    }, 10000).unref?.();
  },
};
