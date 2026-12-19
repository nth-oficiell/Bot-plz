const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { text, v2e } = require('../utils/ui');
const { isStaff } = require('../utils/perms');
const S = require('../utils/status');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('verifapi')
    .setDescription("Teste le bon fonctionnement de l'API et des services (staff)")
    .setContexts(InteractionContextType.Guild),
  execute: async i => {
    if (!isStaff(i.member, i.user)) return i.reply(v2e([text('Cette commande est réservée au staff.')]));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const results = await S.runChecks(i.client, i.guild);
    return i.editReply(S.reportPayload(results));
  }
};
