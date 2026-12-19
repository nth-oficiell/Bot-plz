const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const store = require('../src/store');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('forget')
    .setDescription('Supprimer tes donnees du bot'),
  execute: async i => {
    store.remove(i.user.id);
    return i.reply({ content: '🗑️ Tes donnees ont ete supprimees.', flags: MessageFlags.Ephemeral });
  },
};
