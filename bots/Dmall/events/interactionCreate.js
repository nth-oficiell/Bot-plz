const { Events } = require('discord.js');
const panel = require('../src/panel');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction, client) {
    try {
      if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
      await panel.onInteraction(interaction, client);
    } catch (e) {
      console.error('[dmall] interaction :', e);
    }
  },
};
