const panel = require('./panel');

// La sanction de chaque module se règle maintenant avec son seuil, dans la partie « Anti-spam » du panneau.
const view = (guild, uid) => panel.SECTIONS.spam.view(guild, uid);

module.exports = {
  name: 'config',
  description: 'Anti-spam : seuil et sanction de chaque module',
  access: 'protection',
  args: [],
  async run(ctx) { return ctx.reply(view(ctx.guild, ctx.user.id)); },
  // Un ancien panneau encore ouvert mène au nouveau.
  handler: { ns: 'cfg', handle: (i, [, uid]) => (i.user.id === uid ? i.update(view(i.guild, uid)) : i.deferUpdate()) },
};
