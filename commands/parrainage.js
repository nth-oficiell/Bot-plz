const { SlashCommandBuilder } = require('discord.js');
const { text, sep, v2e } = require('../utils/ui');
const R = require('../utils/rewards');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('parrainage')
    .setDescription('Parrainer un ami : vous gagnez tous les deux des jours offerts')
    .addSubcommand(sc => sc.setName('code').setDescription('Afficher ton code de parrainage'))
    .addSubcommand(sc => sc.setName('utiliser').setDescription('Utiliser le code d’un ami (avant ton premier achat)')
      .addStringOption(o => o.setName('code').setDescription('Code de ton parrain (ex : GLOW-AB12C)').setRequired(true).setMaxLength(20))),
  execute: i => {
    if (i.options.getSubcommand() === 'utiliser') {
      const err = R.useCode(i.user.id, i.options.getString('code'));
      return i.reply(v2e([text(err || `C’est noté ! À ton premier achat, toi et ton parrain gagnez ${R.REFERRAL_DAYS} jours offerts.`)]));
    }
    const code = R.codeOf(i.user.id);
    return i.reply(v2e([
      text('## Ton code de parrainage'), sep(),
      text(`\`${code}\`\n\nDonne-le à un ami. Il fait \`/parrainage utiliser\` avant son premier achat, et quand son paiement est accepté, vous gagnez tous les deux **${R.REFERRAL_DAYS} jours** chacun sur son bot.`)
    ]));
  }
};
