const giveaway = require('../src/giveaway');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
    try {
      await giveaway.onInteraction(interaction);
    } catch (e) {
      console.error('[giveaway] interaction :', e);
    }
  },
};
