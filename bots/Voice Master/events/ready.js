const fs = require('fs');
const path = require('path');
const { Events, Collection } = require('discord.js');
const botconfig = require('../src/botconfig');
const tempvoc = require('../src/lib/tempvoc');
const stats = require('../src/lib/stats');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    Object.defineProperty(client, 'config', { get: () => botconfig.config, configurable: true });

    const commands = new Collection();
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'src', 'commands')).filter(f => f.endsWith('.js'))) {
      const c = require(`../src/commands/${f}`);
      commands.set(c.name, c);
    }
    client.commands = commands;

    // Ne charge les membres complets que pour les serveurs qui affichent un panneau de statistiques.
    const db = require('../src/lib/db');
    const stored = db.get();
    for (const guild of client.guilds.cache.values()) {
      if (!stored.stats?.[guild.id]) continue;
      await guild.members.fetch({ withPresences: true }).catch(() => {});
    }
    await require('../src/lib/emojis').load(client).catch(e => console.error('[emojis]', e.message));
    await tempvoc.sweep(client).catch(() => {});
    await stats.refreshAll(client).catch(() => {});
    stats.startStatsLoop(client);
  },
};
