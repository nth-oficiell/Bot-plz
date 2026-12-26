const { Events } = require('discord.js');
const views = require('../src/views');

// Sélecteur des écrans : st:u:<membre> et st:t, la page choisie dans values. Tout le monde peut changer de page.
module.exports = {
  name: Events.InteractionCreate,
  async execute(i) {
    if (!i.isStringSelectMenu() || !i.customId.startsWith('st:') || !i.guild) return;
    const [, kind, a] = i.customId.split(':');
    const page = i.values[0];
    if (kind === 't') { await i.deferUpdate(); return i.editReply(await views.guild(i.guild, page)); }
    if (kind === 'u') {
      const member = await i.guild.members.fetch(a).catch(() => null);
      if (!member) return i.reply(views.note('Ce membre n’est plus sur le serveur.'));
      await i.deferUpdate();
      return i.editReply(await views.user(member, page));
    }
  },
};
