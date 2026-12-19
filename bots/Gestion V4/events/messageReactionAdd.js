const reactionroles = require('../src/reactionroles');

module.exports = {
  name: 'messageReactionAdd',
  async execute(reaction, user) {
    try { await reactionroles.onReaction(reaction, user, true); } catch (e) { console.error('[reactionroles]', e); }
  }
};
