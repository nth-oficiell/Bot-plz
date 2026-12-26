const tempvoc = require('../src/lib/tempvoc');

module.exports = {
  name: 'voiceStateUpdate',
  async execute(oldState, newState, client) {
    tempvoc.onVoiceState(client, oldState, newState).catch(e => console.log('[TEMPVOC]', e.message));
  },
};
