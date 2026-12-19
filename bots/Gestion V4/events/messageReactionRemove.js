const reactionroles = require('../src/reactionroles');

module.exports = {
  name: 'messageReactionRemove',
  async execute(reaction, user) {
    try { await reactionroles.onReaction(reaction, user, false); } catch (e) { console.error('[reactionroles]', e); }
  }
};
