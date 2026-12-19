const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, v2, v2e } = require('../utils/ui');
const P = require('../utils/panels');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mybots')
    .setDescription('Afficher la liste de vos abonnements')
    .addUserOption(o => o.setName('user').setDescription("Membre dont voir les bots (owners uniquement)").setRequired(false)),
  execute: i => {
    const target = i.options.getUser('user');
    if (!target || target.id === i.user.id) return i.reply(v2(P.buildMyBots(i.user, 0)));
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Seuls les owners peuvent voir les bots des autres.')]));
    return i.reply(v2e(P.buildMyBots(target, 0)));
  }
};
