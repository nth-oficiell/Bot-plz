const coin = require('../src/coin');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isStringSelectMenu() || !interaction.customId.startsWith('help:')) return;
    try { await coin.handleInteraction(interaction, client); } catch (e) { console.error(e); }
  },
};
