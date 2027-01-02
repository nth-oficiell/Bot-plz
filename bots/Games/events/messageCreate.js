const run = require('../src/cmds');
const partie = require('../src/partie');

// Une commande n'est ni une réponse ni un message qui fait vivre le salon.
module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.author?.bot) return;
    if (!await run.prefix(message, client)) await partie.answer(message, client);
  },
};
