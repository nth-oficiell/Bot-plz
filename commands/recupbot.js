const { SlashCommandBuilder } = require('discord.js');
const { data, save, genCode } = require('../utils/db');
const { text, sep, v2eph } = require('../utils/ui');
const runner = require('../utils/runner');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('recupbot')
    .setDescription('Récupérer un bot sur ce compte avec votre code de récupération')
    .addStringOption(o => o.setName('code').setDescription('Code reçu lors de l\'achat').setRequired(true)),
  execute: i => {
    const code = i.options.getString('code').trim().toUpperCase();
    const s = data.subs.find(x => x.code === code);
    if (!s || s.expired || s.expiresAt < Date.now()) return i.reply(v2eph([text('Code invalide ou expiré.')]));
    s.ownerId = i.user.id;
    s.code = genCode();
    save();
    runner.writeConfig(s);
    // Certains bots ne lisent leur propriétaire qu'au démarrage : sans ça, l'ancien compte gardait la main.
    if (runner.isRunning(s.id)) runner.start(s);
    return i.reply(v2eph([
      text('## Bot récupéré'),
      sep(),
      text(`Le bot **${s.name ?? 'Non setup'}** (n°${s.id}, ${s.product}) est maintenant sur ce compte. Retrouvez-le avec \`/mybots\`.\n\n**Nouveau code de récupération :** \`${s.code}\``)
    ]));
  }
};
