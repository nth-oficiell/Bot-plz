const reactionroles = require('../src/reactionroles');
const community = require('../src/community');

module.exports = {
  name: 'messageReactionRemove',
  async execute(reaction, user) {
    try { await reactionroles.onReaction(reaction, user, false); } catch (e) { console.error('[reactionroles]', e); }
    try { await community.onReaction(reaction); } catch (e) { console.error('[starboard]', e); }
  }
};
