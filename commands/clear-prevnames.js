const { SlashCommandBuilder } = require('discord.js');
const prevnames = require('../utils/prevnames');
const { text, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('clear-prevnames').setDescription('Supprime vos anciens pseudos de la base de données'),
  execute: i => {
    prevnames.clear(i.user.id);
    return i.reply(v2e([text('Vos anciens pseudos ont été supprimés de la base de données.')]));
  }
};
