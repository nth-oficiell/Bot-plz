const { P, hasModAccess } = require('./slash-core');
const giveaway = require('./giveaway');

// Le panneau lui-même est dans gwpanel.js (commun aux bots).
async function open(message) {
  if (!hasModAccess(message.member, message.author, message.guild.id, [P.ManageMessages])) return;
  await message.channel.send(giveaway.panel.view(message.guild, message.author.id));
}

module.exports = { open };
