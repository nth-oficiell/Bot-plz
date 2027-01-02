const { Events } = require('discord.js');
const buttons = require('../src/buttons');

// Routeur des boutons persistants du panneau /controller. Ne touche qu'aux
// interactions de bouton dont le customId commence par "musique:" : les
// commandes slash (/play, /help, ...) sont gérées ailleurs par le gestionnaire
// de bot et ne passent pas par ici.
module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;
    if (!interaction.customId.startsWith('musique:')) return;
    const action = interaction.customId.slice('musique:'.length);
    try {
      await buttons.run(action, interaction, interaction.client);
    } catch (e) {
      console.error('[musique:boutons]', e);
    }
  },
};
