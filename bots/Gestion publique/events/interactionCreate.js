const { onInteraction } = require('../src/container');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
    try {
      await onInteraction(interaction);
    } catch (err) {
      // Interaction expiree (10062) : Discord refuse toute reponse, rien a faire.
      if (err?.code === 10062) return;
      throw err;
    }
  },
};
