const { SlashCommandBuilder, PermissionFlagsBits, InteractionContextType, MessageFlags } = require('discord.js');
const { text, v2eph } = require('../utils/ui');
const { isStaff } = require('../utils/perms');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('compteur')
    .setDescription('Affiche le nombre total de bots dans le nom d\'un salon (staff)')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption(o => o.setName('nombre').setDescription('Nombre total de bots de tous les clients').setRequired(true).setMinValue(0).setMaxValue(1000000))
    .addStringOption(o => o.setName('salon').setDescription('ID du salon à renommer').setRequired(true)),
  execute: async i => {
    if (!isStaff(i.member, i.user)) return i.reply(v2eph([text('Cette commande est réservée au staff.')]));
    const count = i.options.getInteger('nombre');
    const id = i.options.getString('salon').replace(/\D/g, '');
    const channel = id && await i.guild.channels.fetch(id).catch(() => null);
    if (!channel) return i.reply(v2eph([text('Salon introuvable sur ce serveur. Vérifiez l\'ID.')]));
    const me = i.guild.members.me;
    if (!channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels])) {
      return i.reply(v2eph([text(`Il me manque la permission « Voir le salon » ou « Gérer les salons » sur <#${channel.id}>.`)]));
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const name = `・🔎：Bots: ${count}`;
    // Discord limite à 2 renommages par salon toutes les 10 minutes : on n'attend pas plus de 8 secondes.
    const rename = channel.setName(name, `/compteur par ${i.user.username}`)
      .then(() => 'ok', e => { console.error('[compteur]', e.message); return 'erreur'; });
    const result = await Promise.race([rename, new Promise(r => setTimeout(r, 8000, 'attente'))]);
    const message = {
      ok: `<#${channel.id}> affiche maintenant **Bots: ${count}**.`,
      attente: 'Discord limite à 2 renommages par 10 minutes : le nom sera changé dès que possible.',
      erreur: 'Le renommage a échoué. Vérifiez mes permissions sur ce salon.'
    }[result];
    const reply = v2eph([text(message)]);
    return i.editReply({ components: reply.components, flags: MessageFlags.IsComponentsV2 });
  }
};
