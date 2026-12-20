const { Events } = require('discord.js');
const panel = require('../src/panel');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    try {
      if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
      const id = interaction.customId || '';
      if (!id.startsWith('dm_')) return;
      await panel.onInteraction(interaction);
    } catch (e) {
      console.error('[dmall] interaction :', e);
    }
  }
};
