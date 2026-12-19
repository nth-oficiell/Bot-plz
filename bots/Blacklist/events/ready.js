const fs = require('fs');
const path = require('path');
const { Events, Collection } = require('discord.js');
const botconfig = require('../src/botconfig');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    Object.defineProperty(client, 'config', { get: () => botconfig.config, configurable: true });

    const file = botconfig.dbFile();
    if (!fs.existsSync(file)) fs.writeFileSync(file, '{}', 'utf-8');
    client.db = JSON.parse(fs.readFileSync(file, 'utf-8') || '{}');
    client.saveDB = () => fs.writeFileSync(file, JSON.stringify(client.db, null, 4));

    const commands = new Collection();
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'src', 'commands')).filter(f => f.endsWith('.js'))) {
      const c = require(`../src/commands/${f}`);
      commands.set(c.name, c);
    }
    client.commands = commands;
  },
};
