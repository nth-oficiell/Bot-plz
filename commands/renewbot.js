const { SlashCommandBuilder } = require('discord.js');
const { v2e } = require('../utils/ui');
const S = require('../utils/shop');

module.exports = {
  data: new SlashCommandBuilder().setName('renewbot').setDescription('Ouvre un menu interactif pour renouveler vos bots'),
  execute: i => i.reply(v2e(S.buildRenewPick(i.user.id)))
};
