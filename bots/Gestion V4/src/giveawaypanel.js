const { P, hasModAccess, payload } = require('./core');
const giveaway = require('./giveaway');

// Le panneau lui-même est dans gwpanel.js (commun aux bots).
async function open(message) {
  if (!hasModAccess(message.member, message.author, message.guild.id, [P.ManageMessages])) {
    return message.channel.send(payload({ title: 'Giveaway', body: 'Tu n’as pas la permission d’utiliser cette commande.' }));
  }
  return message.channel.send(giveaway.panel.view(message.guild, message.author.id));
}

module.exports = { open };
