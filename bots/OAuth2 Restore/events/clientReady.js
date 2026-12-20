const { Events } = require('discord.js');
const web = require('../src/web');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client, sub) {
    web.start(sub, client);
  }
};
