const { SlashCommandBuilder } = require('discord.js');
const views = require('../src/views');
const botconfig = require('../src/botconfig');

module.exports = {
  data: new SlashCommandBuilder().setName('help').setDescription('Les commandes du bot'),
  execute: i => i.reply(views.help(botconfig.prefix())),
};
