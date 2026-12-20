const giveaway = require('../src/giveaway');

module.exports = {
  name: 'messageReactionAdd',
  async execute(reaction, user) {
    try {
      await giveaway.onReaction(reaction, user, true);
    } catch (e) {
      console.error('[giveaway] réaction ajoutée :', e);
    }
  },
};
