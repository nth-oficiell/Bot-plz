const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const blacklist = require('../utils/blacklist');
const { text, sep, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unbl')
    .setDescription('Retirer un utilisateur de la blacklist globale (owners)')
    .addUserOption(o => o.setName('user').setDescription('Utilisateur à retirer de la blacklist').setRequired(true)),

  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const user = i.options.getUser('user', true);
    if (!user) return i.reply(v2e([text('Utilisateur introuvable.')]));
    if (!blacklist.remove(user.id)) {
      return i.reply({
        ...v2e([text(`${user.username ?? 'Cet utilisateur'} n'est pas blacklisté.`)]),
        allowedMentions: { parse: [] }
      });
    }
    return i.reply({
      ...v2e([
        text('## Blacklist retirée'),
        sep(),
        text(`**Utilisateur :** ${user.username ?? 'Utilisateur'} (\`${user.id}\`)\n\nIl n'est plus blacklisté : il ne sera plus re-banni à la reconnexion.\nLes bans déjà posés sur les serveurs restent à lever manuellement.`)
      ]),
      allowedMentions: { parse: [] }
    });
  }
};
