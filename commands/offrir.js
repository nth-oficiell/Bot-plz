const { SlashCommandBuilder } = require('discord.js');
const { data, save, genCode } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('offrir')
    .setDescription('Offrir un de tes bots pas encore installé à un ami, avec un mot')
    .addIntegerOption(o => o.setName('bot').setDescription('Le bot à offrir (pas encore installé)').setRequired(true).setAutocomplete(true))
    .addUserOption(o => o.setName('ami').setDescription('La personne qui le reçoit').setRequired(true))
    .addStringOption(o => o.setName('mot').setDescription('Un petit mot pour elle').setMaxLength(500)),
  autocomplete: i => i.respond(data.subs.filter(s => s.ownerId === i.user.id && !s.token && !s.expired).slice(0, 25)
    .map(s => ({ name: `${s.product} (n°${s.id})`, value: s.id }))).catch(() => {}),
  execute: async i => {
    const s = data.subs.find(x => x.id === i.options.getInteger('bot') && x.ownerId === i.user.id);
    const friend = i.options.getUser('ami');
    if (!s) return i.reply(v2e([text('Ce bot n’est pas à toi.')]));
    if (s.token || s.expired) return i.reply(v2e([text('Seul un bot pas encore installé (sans token) peut être offert.')]));
    if (friend.bot || friend.id === i.user.id) return i.reply(v2e([text('Choisis un ami, pas toi ni un bot.')]));
    s.ownerId = friend.id;
    s.giftedBy = i.user.id;
    // Nouveau code de récupération : l'ancien, connu de celui qui offre, ne marche plus.
    s.code = genCode();
    save();
    const word = i.options.getString('mot');
    let told = true;
    await friend.send(v2([
      text('## 🎁 On t’offre un bot !'), sep(),
      text(`<@${i.user.id}> t’offre **${s.product}** (n°${s.id}), valable jusqu’au <t:${Math.floor(s.expiresAt / 1000)}:D>.${word ? `\n\n> ${word.replace(/\n/g, '\n> ')}` : ''}\n\nPour le démarrer : \`/changetoken\`. Code de récupération : \`${s.code}\``)
    ])).catch(() => { told = false; });
    return i.reply(v2e([text(`**${s.product}** n°${s.id} est maintenant à ${friend}.${told ? ' Je lui ai envoyé ton mot en MP.' : ' Ses MP sont fermés : préviens-le toi-même, il le verra dans `/mybots`.'}`)]));
  }
};
