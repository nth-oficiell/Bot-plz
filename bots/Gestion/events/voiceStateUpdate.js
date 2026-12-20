const voice = require('../src/voice');
const tempvoice = require('../src/tempvoice');

module.exports = {
  name: 'voiceStateUpdate',
  async execute(oldState, newState) {
    try { await voice.onVoiceState(oldState, newState); } catch (e) { console.error('[voice]', e); }
    try { await tempvoice.onVoiceState(oldState, newState); } catch (e) { console.error('[tempvoice]', e); }
  },
};
