const path = require('path');
const { Events, Collection } = require('discord.js');
const { GiveawaysManager } = require('discord-giveaways');
const ms = require('ms');
const botconfig = require('../src/botconfig');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    Object.defineProperty(client, 'config', { get: () => botconfig.config, configurable: true });
    client.ms = ms;

    const commands = new Collection();
    for (const f of require('fs').readdirSync(path.join(__dirname, '..', 'src', 'commands')).filter(f => f.endsWith('.js'))) {
      const c = require(`../src/commands/${f}`);
      commands.set(c.name, c);
    }
    client.commands = commands;

    client.giveawaysManager = new GiveawaysManager(client, {
      storage: path.join(botconfig.dataDir(), 'giveaways.json'),
      default: { botsCanWin: false, reaction: '🎉', lastChance: false },
    });
  },
};
