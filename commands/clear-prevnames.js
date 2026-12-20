const { SlashCommandBuilder } = require('discord.js');
const { data, save } = require('../utils/db');
const { text, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('clear-prevnames').setDescription('Supprime vos anciens pseudos de la base de données'),
  execute: i => {
    if (data.prevnames[i.user.id]) {
      delete data.prevnames[i.user.id];
      save();
    }
    return i.reply(v2e([text('Vos anciens pseudos ont été supprimés de la base de données.')]));
  }
};
