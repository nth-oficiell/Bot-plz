const panel = require('../src/panel');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    try {
      await panel.onInteraction(interaction);
    } catch (e) {
      console.error('[raid] interaction :', e);
    }
  }
};
