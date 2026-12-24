const { Events } = require('discord.js');
const { claim, spin } = require('../src/event');

module.exports = {
  name: Events.InteractionCreate,
  async execute(i, client, sub) {
    if (!i.inGuild()) return;
    if (i.isButton() && i.customId.startsWith('ev_claim:')) return claim(i);
    if (i.isStringSelectMenu() && i.customId === 'ev_wheel') return spin(i, sub);
  }
};
