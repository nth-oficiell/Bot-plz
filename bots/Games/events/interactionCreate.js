const run = require('../src/cmds');

// Boutons, menus et formulaires.
module.exports = {
  name: 'interactionCreate',
  async execute(i) {
    if (i.isMessageComponent?.() || i.isModalSubmit?.()) await run.interaction(i);
  },
};
