const { SlashCommandBuilder } = require('discord.js');
const views = require('../src/views');

module.exports = {
  data: new SlashCommandBuilder().setName('serveur').setDescription('Les stats du serveur : messages, vocal, membres actifs, classements'),
  async execute(i) { await i.deferReply(); return i.editReply(await views.guild(i.guild, 'g', i.user.id)); },
};
