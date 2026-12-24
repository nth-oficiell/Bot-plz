const reactionroles = require('../src/reactionroles');
const community = require('../src/community');

module.exports = {
  name: 'messageReactionAdd',
  async execute(reaction, user) {
    try { await reactionroles.onReaction(reaction, user, true); } catch (e) { console.error('[reactionroles]', e); }
    try { await community.onReaction(reaction); } catch (e) { console.error('[starboard]', e); }
  }
};
