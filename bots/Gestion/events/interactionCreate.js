const { onInteraction } = require('../src/container');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
    await onInteraction(interaction);
  },
};
