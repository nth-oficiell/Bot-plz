const coin = require('../src/coin');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.inGuild() || message.author.bot) return;
    try { await coin.onMessage(message, client); } catch (e) { console.error(e); }
  },
};
