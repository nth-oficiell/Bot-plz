const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('radio')
    .setDescription('Suite automatique : une musique proche démarre quand la file est vide')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('etat').setDescription('Vide = change l\'état').addChoices(
      { name: 'Activée', value: 'on' },
      { name: 'Désactivée', value: 'off' },
    )),
  async execute(i, client) {
    return run('radio', i, client);
  },
};
