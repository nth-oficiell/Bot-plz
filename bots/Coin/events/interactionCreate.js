const coin = require('../src/coin');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    const id = interaction.customId || '';
    const handled = id.startsWith('help:') || id.startsWith('ow_bc:') || id.startsWith('ow_bcm:') || id.startsWith('ctn_');
    if (!handled) return;
    try { await coin.handleInteraction(interaction, client); } catch (e) {
      if (e?.code === 10062) return;
      console.error(e);
    }
  },
};
