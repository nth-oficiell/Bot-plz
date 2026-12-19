const { SlashCommandBuilder } = require('discord.js');
const botConfig = require('../config');

module.exports = {
  data: new SlashCommandBuilder().setName('ping').setDescription('Latence du bot'),
  execute: i => i.reply({ content: `Pong : ${i.client.ws.ping} ms (bot n°${botConfig.subId})`, ephemeral: true })
};
