const giveaway = require('../src/giveaway');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
    try {
      if (interaction.isButton()) await giveaway.onInteraction(interaction);
    } catch (e) {
      console.error('[giveaway] interaction :', e);
    }
  },
};
