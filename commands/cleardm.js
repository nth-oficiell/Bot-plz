const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { text, v2 } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder().setName('cleardm').setDescription('Supprime tous les messages du bot en DM'),
  execute: async (i, client) => {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    let n = 0;
    try {
      const dm = await i.user.createDM();
      let before;
      for (;;) {
        const msgs = await dm.messages.fetch({ limit: 100, before });
        if (!msgs.size) break;
        before = msgs.last().id;
        for (const m of msgs.filter(m => m.author.id === client.user.id).values()) {
          try { await m.delete(); n++; } catch {}
        }
      }
    } catch (e) { console.error(e); }
    return i.editReply(v2([text(`${n} message${n > 1 ? 's' : ''} supprimé${n > 1 ? 's' : ''}.`)]));
  }
};
