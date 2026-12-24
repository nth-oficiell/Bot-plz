const { SlashCommandBuilder, ChannelType, MessageFlags } = require('discord.js');
const config = require('../config');
const { text, sep, ts, v2eph } = require('../utils/ui');
const G = require('../utils/gifts');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('calendrier')
    .setDescription('Calendrier de l\'Avent : offrir un essai de bot à tous ceux qui cliquent (owners)')
    .addSubcommand(sc => sc
      .setName('panel')
      .setDescription('Envoyer le cadeau du jour dans un salon')
      .addChannelOption(o => o.setName('salon').setDescription('Salon où envoyer le cadeau (par défaut : ici)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption(o => o.setName('bot').setDescription('Bot offert (par défaut : Gestion)').setAutocomplete(true))
      .addStringOption(o => o.setName('temps').setDescription('Durée du bot offert : 1h, 12h, 1j, 2j, 7j, 1 mois… (par défaut : 2j)').setAutocomplete(true).setMaxLength(20))
      .addIntegerOption(o => o.setName('heures').setDescription('Ouvert pendant combien d\'heures (par défaut : jusqu\'à minuit)').setMinValue(1).setMaxValue(168))
      .addStringOption(o => o.setName('message').setDescription('Petit mot affiché au-dessus du cadeau').setMaxLength(500)))
    .addSubcommand(sc => sc
      .setName('stats')
      .setDescription('Voir combien de cadeaux ont été ouverts')),

  autocomplete: i => {
    const f = i.options.getFocused(true);
    if (f.name === 'temps') return i.respond(G.durationChoices(f.value));
    const q = String(f.value).toLowerCase();
    return i.respond(G.giftProducts().filter(p => p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p })));
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
    const sub = i.options.getSubcommand();

    if (sub === 'stats') {
      const list = Object.values(G.state().calendars).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
      if (!list.length) return i.reply(v2eph([text('Aucun calendrier envoyé pour l\'instant.')]));
      return i.reply(v2eph([
        text('## Calendrier de l\'Avent'),
        sep(),
        text(list.map(c => `**${c.dayLabel}** · ${c.product} ${G.durationText(c)} · <#${c.channelId}> · **${c.claimed.length}** ouvert${c.claimed.length > 1 ? 's' : ''} · ${Date.now() < c.endsAt ? `ferme <t:${ts(c.endsAt)}:R>` : 'terminé'}`).join('\n'))
      ]));
    }

    const channel = i.options.getChannel('salon') || i.channel;
    const product = i.options.getString('bot') || 'Gestion';
    if (!G.giftProducts().includes(product)) return i.reply(v2eph([text(`Le bot **${product}** n'existe pas ou ne peut pas être offert.`)]));
    const rawDur = i.options.getString('temps') || '2j';
    const dur = G.parseDuration(rawDur);
    if (!dur) return i.reply(v2eph([text(`Durée \`${rawDur}\` illisible. Exemples : \`1h\`, \`2j\`, \`1 semaine\`, \`1 mois\` (de 10 minutes à 5 ans).`)]));
    const hours = i.options.getInteger('heures');
    const endsAt = hours ? Date.now() + hours * 3600 * 1000 : G.endOfParisDay();
    if (!channel?.isTextBased?.() || !channel.send) return i.reply(v2eph([text('Je ne peux pas écrire dans ce salon.')]));

    const cal = G.createCalendar({ channelId: channel.id, product, dur, endsAt, message: i.options.getString('message'), by: i.user.id });
    let msg;
    try { msg = await channel.send(G.calendarView(cal)); }
    catch {
      delete G.state().calendars[cal.id];
      return i.reply(v2eph([text(`Impossible d'envoyer le cadeau dans <#${channel.id}> : vérifie mes permissions.`)]));
    }
    cal.messageId = msg.id;
    require('../utils/db').save();
    return i.reply(v2eph([
      text('## Cadeau envoyé'),
      sep(),
      text(`Le cadeau du **${cal.dayLabel}** est dans <#${channel.id}> : **${G.durationText(cal)}** de **${product}** pour chaque personne qui clique, jusqu'à <t:${ts(endsAt)}:f>.\n[Voir le message](${msg.url})`)
    ]));
  }
};
