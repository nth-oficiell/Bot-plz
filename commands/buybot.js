const { SlashCommandBuilder } = require('discord.js');
const { v2 } = require('../utils/ui');
const S = require('../utils/shop');

module.exports = {
  data: new SlashCommandBuilder().setName('buybot').setDescription('Acheter un bot'),
  execute: i => {
    const s = S.getS(i.user.id);
    return i.reply(v2(S.buildCart(s.cart, s.coupon)));
  }
};
