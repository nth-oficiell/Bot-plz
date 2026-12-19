const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const store = require('../src/store');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('count')
    .setDescription('Nombre de membres sauvegardes')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  execute: async i => {
    return i.reply({ content: `${store.count()} membres sauvegardes.`, flags: MessageFlags.Ephemeral });
  },
};
