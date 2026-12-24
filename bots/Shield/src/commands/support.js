const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { box, text, sep, footer, payload } = require('../utils/ui');

const SUPPORT_URL = 'https://discord.gg/qc66WNmGfx';

module.exports = {
  name: 'support',
  description: 'Obtenir le lien du serveur de support',
  access: 'public',
  args: [],
  async run(ctx) {
    const c = box();
    text(c, '## Support');
    sep(c);
    text(c, 'Une question, un souci ou une suggestion ? Rejoignez le serveur de support.');
    sep(c);
    c.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Rejoindre le support').setStyle(ButtonStyle.Link).setURL(SUPPORT_URL),
      ),
    );
    return ctx.reply(payload(footer(c)));
  },
};
