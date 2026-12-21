const { SlashCommandBuilder, InteractionContextType } = require('discord.js');
const { run } = require('../src/commands');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('loop')
    .setDescription("Règle la boucle (désactivée, musique ou file)")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('mode').setDescription('Mode de boucle').addChoices(
      { name: 'Désactivée', value: 'off' },
      { name: 'Musique en cours', value: 'track' },
      { name: 'File', value: 'queue' },
    )),
  async execute(i, client) {
    return run('loop', i, client);
  },
};
