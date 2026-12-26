const tempvoc = require('../src/lib/tempvoc');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (interaction.isButton() || interaction.isModalSubmit() || interaction.isAnySelectMenu()) {
      return tempvoc.handle(client, interaction).catch(e => console.log('[TEMPVOC]', e.message));
    }
  },
};
