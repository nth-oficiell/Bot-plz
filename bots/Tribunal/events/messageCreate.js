const run = require('../src/cmds');
const fiches = require('../src/fiches');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild) return;
    fiches.voir(message); // pour savoir qui a fait bannir par un autre bot
    if (message.author?.bot) return;
    await run.prefix(message, client);
  },
};
