module.exports = {
  name: 'messageReactionAdd',
  async execute(reaction, user) {
    try { await require('../src/rolemenu').onReaction(reaction, user, true); } catch (e) { console.error('[rolemenu]', e); }
  },
};
