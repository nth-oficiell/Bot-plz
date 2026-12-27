const { Events } = require('discord.js');
const tracker = require('../src/tracker');
const run = require('../src/run');

module.exports = {
  name: Events.MessageCreate,
  async execute(message, client) {
    if (!message.guild || message.author.bot) return;
    tracker.onMessage(message);
    return run.prefix(message, client);
  },
};
