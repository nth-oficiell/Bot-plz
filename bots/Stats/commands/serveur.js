const { SlashCommandBuilder } = require('discord.js');
const views = require('../src/views');

module.exports = {
  data: new SlashCommandBuilder().setName('serveur').setDescription('Les stats du serveur : messages, vocal, membres actifs, classements'),
  execute: i => i.reply(views.guild(i.guild, 'g')),
};
