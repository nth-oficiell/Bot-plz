const giveaway = require('../src/giveaway');

module.exports = {
  name: 'messageReactionRemove',
  async execute(reaction, user) {
    try {
      await giveaway.onReaction(reaction, user, false);
    } catch (e) {
      console.error('[giveaway] réaction retirée :', e);
    }
  },
};
