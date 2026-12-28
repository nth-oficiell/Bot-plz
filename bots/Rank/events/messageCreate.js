const { Events } = require('discord.js');
const run = require('../src/run');

module.exports = {
  name: Events.MessageCreate,
  async execute(message, client) {
    if (!message.guild || message.author.bot) return;
    return run.prefix(message, client);
  },
};
