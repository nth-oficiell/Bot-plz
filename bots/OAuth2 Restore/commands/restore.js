const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const { ready, getValidToken, addMember } = require('../src/oauth');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restore')
    .setDescription('Reajouter les membres sauvegardes a CE serveur')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  execute: async i => {
    const cfg = botconfig.get();
    const err = ready(cfg);
    if (err) return i.reply({ content: '❌ ' + err, flags: MessageFlags.Ephemeral });
    await i.reply({ content: '⏳ Restauration en cours...', flags: MessageFlags.Ephemeral });
    let ok = 0, already = 0, failed = 0;
    for (const row of store.all()) {
      const token = await getValidToken(cfg, row);
      if (!token) { failed++; continue; }
      try {
        const status = await addMember(cfg, i.guildId, row.user_id, token);
        if (status === 201) ok++;
        else if (status === 204) already++;
        else failed++;
      } catch {
        failed++;
      }
    }
    return i.followUp({
      content: `✅ Ajoutes : ${ok}\n↩️ Deja presents : ${already}\n❌ Echecs : ${failed}`,
      flags: MessageFlags.Ephemeral,
    });
  },
};
