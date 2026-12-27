const { Events } = require('discord.js');
const run = require('../src/run');

// Boutons, menus et recherche des écrans du bot (sx:...).
module.exports = {
  name: Events.InteractionCreate,
  async execute(i) {
    if (!i.isButton() && !i.isStringSelectMenu() && !i.isModalSubmit()) return;
    try { await run.interaction(i); } catch (e) { console.error('[stats] bouton', e); }
  },
};
