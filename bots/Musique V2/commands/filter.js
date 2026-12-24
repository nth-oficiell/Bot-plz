const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('filter')
    .setDescription('Applique un filtre audio à la musique en cours')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('type').setDescription('Filtre à appliquer').addChoices(
      { name: 'Basses boostées', value: 'bassboost' },
      { name: 'Nightcore', value: 'nightcore' },
      { name: 'Vaporwave', value: 'vaporwave' },
      { name: 'Karaoké', value: 'karaoke' },
      { name: 'Audio 8D', value: '8d' },
      { name: 'Vibrato', value: 'vibrato' },
      { name: 'Trémolo', value: 'tremolo' },
      { name: 'Désactivé', value: 'off' },
    )),
  async execute(i, client) {
    return run('filter', i, client);
  },
};
