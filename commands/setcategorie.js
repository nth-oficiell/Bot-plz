const { SlashCommandBuilder, ChannelSelectMenuBuilder, ChannelType, InteractionContextType } = require('discord.js');
const { text, sep, row, v2eph } = require('../utils/ui');
const { isStaff } = require('../utils/perms');
const { data } = require('../utils/db');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setcategorie')
    .setDescription("Définir la catégorie où les tickets s'ouvrent")
    .setContexts(InteractionContextType.Guild),
  execute: i => {
    if (!isStaff(i.member, i.user)) return i.reply(v2eph([text('Cette commande est réservée au staff.')]));
    const cur = data.settings?.[i.guildId]?.ticketCategory;
    return i.reply(v2eph([
      text('## Catégorie des tickets'),
      sep(),
      text(`Choisissez la catégorie où les tickets seront créés.\n**Catégorie actuelle :** ${cur ? `<#${cur}>` : 'aucune'}`),
      row(new ChannelSelectMenuBuilder().setCustomId('ticket_category').setPlaceholder('Choisir la catégorie').setChannelTypes(ChannelType.GuildCategory).setMinValues(1).setMaxValues(1))
    ]));
  }
};
