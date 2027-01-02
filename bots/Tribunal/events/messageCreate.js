const run = require('../src/cmds');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.author?.bot) return;
    await run.prefix(message, client);
  },
};
