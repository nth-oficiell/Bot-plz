const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { box, text, sep, payload } = require('../utils/ui');

const SUPPORT_URL = 'https://discord.gg/qc66WNmGfx';

module.exports = {
  name: 'support',
  description: 'Obtenir le lien du serveur de support',
  access: 'public',
  args: [],
  async run(ctx) {
    const c = box();
    text(c, `## Support\nUne question, un souci ou une suggestion ? Rejoignez le serveur de support.\n${SUPPORT_URL}`);
    sep(c);
    c.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Rejoindre le support').setStyle(ButtonStyle.Link).setURL(SUPPORT_URL),
      ),
    );
    return ctx.reply(payload(c));
  },
};
