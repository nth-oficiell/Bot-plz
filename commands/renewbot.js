const { SlashCommandBuilder } = require('discord.js');
const { text, sep, v2e } = require('../utils/ui');
const S = require('../utils/shop');

module.exports = {
  data: new SlashCommandBuilder().setName('renewbot').setDescription('Ouvre un menu interactif pour renouveler tes bots'),
  execute: i => {
    const m = S.maintenanceInfo();
    if (m) return i.reply(v2e([
      text('## Maintenance en cours'),
      sep(),
      text(m.message || 'Les renouvellements sont temporairement suspendus. Merci de réessayer plus tard.')
    ]));
    return i.reply(v2e(S.buildRenewPick(i.user.id)));
  }
};
