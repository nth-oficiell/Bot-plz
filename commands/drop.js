const { SlashCommandBuilder, ChannelType } = require('discord.js');
const config = require('../config');
const { text, sep, v2eph } = require('../utils/ui');
const G = require('../utils/gifts');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('drop')
    .setDescription('Lancer un drop : le premier qui clique gagne (owners)')
    .addChannelOption(o => o.setName('salon').setDescription('Salon du drop (par défaut : ici)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('bot').setDescription('Bot à gagner (donné automatiquement)').setAutocomplete(true))
    .addIntegerOption(o => o.setName('temps').setDescription('Durée du bot gagné')
      .addChoices(...config.durations.map(d => ({ name: d.label, value: d.months }))))
    .addIntegerOption(o => o.setName('jours').setDescription('Ou une durée en jours (remplace « temps »)').setMinValue(1).setMaxValue(365))
    .addStringOption(o => o.setName('lot').setDescription('Autre lot à gagner (ex : Nitro, code promo…), remis par le staff').setMaxLength(200))
    .addStringOption(o => o.setName('titre').setDescription('Titre du drop').setMaxLength(80))
    .addStringOption(o => o.setName('message').setDescription('Texte affiché au-dessus du bouton').setMaxLength(500)),

  autocomplete: i => {
    const q = i.options.getFocused().toLowerCase();
    return i.respond(G.giftProducts().filter(p => p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p })));
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
    const channel = i.options.getChannel('salon') || i.channel;
    const product = i.options.getString('bot');
    const prize = i.options.getString('lot');
    const days = i.options.getInteger('jours') || 0;
    const months = days ? 0 : (i.options.getInteger('temps') || 0);
    if (!product && !prize) return i.reply(v2eph([text('Choisis un `bot` à gagner, ou décris un `lot`.')]));
    if (product && !G.giftProducts().includes(product)) return i.reply(v2eph([text(`Le bot **${product}** n'existe pas ou ne peut pas être offert.`)]));
    if (product && !days && !months) return i.reply(v2eph([text('Indique la durée du bot gagné avec `temps` ou `jours`.')]));
    if (!channel?.isTextBased?.() || !channel.send) return i.reply(v2eph([text('Je ne peux pas écrire dans ce salon.')]));

    const d = G.createDrop({ channelId: channel.id, product, days, months, prize, title: i.options.getString('titre'), message: i.options.getString('message'), by: i.user.id });
    let msg;
    try { msg = await channel.send(G.dropView(d)); }
    catch {
      delete G.state().drops[d.id];
      return i.reply(v2eph([text(`Impossible d'envoyer le drop dans <#${channel.id}> : vérifie mes permissions.`)]));
    }
    d.messageId = msg.id;
    require('../utils/db').save();
    return i.reply(v2eph([
      text('## Drop lancé'),
      sep(),
      text(`À gagner : ${G.dropPrize(d)}\nDans <#${channel.id}>, le premier qui clique gagne.\n[Voir le message](${msg.url})`)
    ]));
  }
};
