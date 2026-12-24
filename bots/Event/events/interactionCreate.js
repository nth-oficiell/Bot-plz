const { Events } = require('discord.js');
const { claim, spin, answerQuiz } = require('../src/event');

module.exports = {
  name: Events.InteractionCreate,
  async execute(i, client, sub) {
    if (!i.inGuild()) return;
    if (i.isButton() && i.customId.startsWith('ev_claim:')) return claim(i);
    if (i.isButton() && i.customId.startsWith('ev_quiz:')) return answerQuiz(i);
    if (i.isButton() && i.customId === 'ev_spin') return spin(i, sub);
  }
};
