const { SlashCommandBuilder, ChannelType } = require('discord.js');
const config = require('../config');
const { text, sep, v2eph } = require('../utils/ui');
const botlog = require('../utils/botlog');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('botlogs')
    .setDescription('Salon où sont notées toutes les actions sur les bots (owners)')
    .addChannelOption(o => o.setName('salon').setDescription('Salon des logs').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addBooleanOption(o => o.setName('desactiver').setDescription('Arrêter les logs')),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
    const list = 'Bots créés (achat, `/add bot`, cadeaux, drops) et renouvelés, tokens configurés (le token lui-même n\'est jamais affiché), démarrages, arrêts, statuts, mises à jour, suppressions, expirations, ajouts et retraits de serveurs de tous les bots (y compris les bots perso), actions du panneau web et commandes owners.';
    if (i.options.getBoolean('desactiver')) {
      botlog.setChannel(null);
      return i.reply(v2eph([text('## Logs des bots'), sep(), text('Les logs sont désactivés.')]));
    }
    const ch = i.options.getChannel('salon');
    if (!ch) {
      const cur = botlog.channelId();
      return i.reply(v2eph([text('## Logs des bots'), sep(), text(`${cur ? `Salon actuel : <#${cur}>` : 'Aucun salon réglé.'}\n\n**Ce qui est noté :** ${list}\n-# \`/botlogs salon:#salon\` pour le régler, \`/botlogs desactiver:True\` pour arrêter.`)]));
    }
    const me = ch.guild?.members?.me;
    if (me && !ch.permissionsFor(me)?.has(['ViewChannel', 'SendMessages'])) return i.reply(v2eph([text(`Je ne peux pas écrire dans <#${ch.id}> : donne-moi les permissions Voir le salon et Envoyer des messages.`)]));
    botlog.setChannel(ch.id);
    await i.reply(v2eph([text('## Logs des bots'), sep(), text(`Les logs arrivent maintenant dans <#${ch.id}>.\n\n**Ce qui est noté :** ${list}`)]));
  }
};
