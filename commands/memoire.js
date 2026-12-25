const os = require('os');
const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, v2e } = require('../utils/ui');
const memory = require('../utils/memory');

// Ce qui prend la mémoire du VPS, et un ménage tout de suite.
module.exports = {
  data: new SlashCommandBuilder().setName('memoire').setDescription('Voir ce qui prend la mémoire du VPS et en libérer (owners)'),
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const before = memory.used();
    const freed = memory.clean();
    return i.reply(v2e([
      text('## Mémoire du VPS'),
      sep(),
      text(`**Utilisée :** ${memory.used()} % de ${memory.mo(os.totalmem())} (${before} % avant le ménage)\n**Libéré par le manager :** ${memory.mo(freed)}`),
      sep(),
      text(`**Ce qui en prend le plus**\n${memory.report(6) || '- Je n’ai pas le droit de le voir sur ce serveur.'}`)
    ]));
  }
};
