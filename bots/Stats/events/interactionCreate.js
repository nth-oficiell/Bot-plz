const { Events } = require('discord.js');
const views = require('../src/views');

// Sélecteur des écrans : st:u:<membre>:<auteur> et st:t:<auteur>. Seule la personne qui a lancé la commande peut changer de page.
module.exports = {
  name: Events.InteractionCreate,
  async execute(i) {
    if (!i.isStringSelectMenu() || !i.customId.startsWith('st:') || !i.guild) return;
    const [, kind, a, b] = i.customId.split(':');
    const page = i.values[0];
    const by = kind === 't' ? a : b;
    if (by && by !== i.user.id) return i.reply(views.note('Ce panneau n’est pas à toi. Lance ta propre commande pour voir tes stats.'));
    if (kind === 't') { await i.deferUpdate(); return i.editReply(await views.guild(i.guild, page, by)); }
    if (kind === 'u') {
      const member = await i.guild.members.fetch(a).catch(() => null);
      if (!member) return i.reply(views.note('Ce membre n’est plus sur le serveur.'));
      await i.deferUpdate();
      return i.editReply(await views.user(member, page, by));
    }
  },
};
