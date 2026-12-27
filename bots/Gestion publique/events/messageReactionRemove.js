module.exports = {
  name: 'messageReactionRemove',
  async execute(reaction, user) {
    try { await require('../src/rolemenu').onReaction(reaction, user, false); } catch (e) { console.error('[rolemenu]', e); }
    try { await require('../src/msgrole').onReaction(reaction, user, false); } catch (e) { console.error('[msgrole]', e); }
  },
};
