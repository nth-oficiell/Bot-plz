const { SlashCommandBuilder, ChannelSelectMenuBuilder, ChannelType, InteractionContextType } = require('discord.js');
const { text, sep, row, v2eph } = require('../utils/ui');
const { isStaff } = require('../utils/perms');
const { data } = require('../utils/db');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Envoyer le panneau du centre de support dans un salon')
    .setContexts(InteractionContextType.Guild),
  execute: i => {
    if (!isStaff(i.member, i.user)) return i.reply(v2eph([text('Cette commande est réservée au staff.')]));
    const hasCat = !!data.settings?.[i.guildId]?.ticketCategory;
    return i.reply(v2eph([
      text('## Centre de support'),
      sep(),
      text(`Choisissez le salon où envoyer le panneau.${hasCat ? '' : "\n\nLa catégorie des tickets n'est pas définie : utilisez aussi `/setcategorie`."}`),
      row(new ChannelSelectMenuBuilder().setCustomId('ticket_panel_channel').setPlaceholder('Choisir le salon').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1))
    ]));
  }
};
