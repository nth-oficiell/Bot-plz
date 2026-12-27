const { SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags } = require('discord.js');
const config = require('../config');
const { text, v2eph } = require('../utils/ui');
const C = require('../utils/catalogue');

const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('catalogue')
    .setDescription('Publier le catalogue des bots dans un salon (owners)')
    .addChannelOption(o => o.setName('salon').setDescription('Salon où publier le catalogue').setRequired(true)
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
    if (!C.list().length) return i.reply(v2eph([text('Aucun bot disponible pour le moment.')]));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const channel = i.options.getChannel('salon', true);
    try {
      if (channel.permissionsFor?.(i.guild.members.me)?.has(NEEDED) === false) throw new Error('permissions');
      await channel.send(C.panel());
    } catch (e) {
      console.warn('[catalogue] envoi impossible :', e.message);
      return i.editReply(v2eph([text(`Impossible d'envoyer le catalogue dans <#${channel.id}> : vérifie que je peux voir le salon et y écrire.`)]));
    }
    return i.editReply(v2eph([text(`Catalogue publié dans <#${channel.id}>.`)]));
  }
};
