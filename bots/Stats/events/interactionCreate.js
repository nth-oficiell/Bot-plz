const { Events } = require('discord.js');
const views = require('../src/views');

// Boutons des écrans : st:u:<membre>:<page> et st:t:<page>. Tout le monde peut changer d'onglet.
module.exports = {
  name: Events.InteractionCreate,
  async execute(i) {
    if (!i.isButton() || !i.customId.startsWith('st:') || !i.guild) return;
    const [, kind, a, b] = i.customId.split(':');
    if (kind === 't') return i.update(views.guild(i.guild, a));
    if (kind === 'u') {
      const member = await i.guild.members.fetch(a).catch(() => null);
      if (!member) return i.reply(views.note('Ce membre n’est plus sur le serveur.'));
      return i.update(views.user(member, b));
    }
  },
};
