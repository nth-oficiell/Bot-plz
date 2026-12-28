const { Events } = require('discord.js');
const run = require('../src/run');

// Boutons, menus et formulaires du bot (rk:...).
module.exports = {
  name: Events.InteractionCreate,
  async execute(i) {
    if (!i.isMessageComponent() && !i.isModalSubmit()) return;
    return run.interaction(i);
  },
};
