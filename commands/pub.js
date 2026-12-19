const { SlashCommandBuilder } = require('discord.js');
const { data } = require('../utils/db');
const { text, sep, v2 } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('pub')
    .setDescription('Afficher la liste des bots publics et leurs liens'),

  execute: i => {
    const list = Object.values(data.publicBots || {})
      .filter(b => b && b.name && b.link)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'fr'));
    if (!list.length) {
      return i.reply(v2([
        text('## Bots publics'),
        sep(),
        text("Aucun bot public pour le moment. Un owner peut en ajouter avec `/public ajouter`.")
      ]));
    }
    const lines = [];
    let size = 0;
    for (let k = 0; k < list.length; k++) {
      const b = list[k];
      const line = `- **${b.name}** : ${b.link}`;
      if (size + line.length + 1 > 3600) {
        lines.push(`- … et ${list.length - k} autre(s)`);
        break;
      }
      lines.push(line);
      size += line.length + 1;
    }
    return i.reply(v2([
      text(`## Bots publics (${list.length})`),
      sep(),
      text(lines.join('\n'))
    ]));
  }
};
