const voice = require('../src/voice');
const tempvoice = require('../src/tempvoice');
const voicestats = require('../src/voicestats');

module.exports = {
  name: 'voiceStateUpdate',
  async execute(oldState, newState) {
    require('../src/morelogs').voice(oldState, newState);
    try { await voice.onVoiceState(oldState, newState); } catch (e) { console.error('[voice]', e); }
    try { voicestats.onVoiceState(oldState, newState); } catch (e) { console.error('[voicestats]', e); }
    try { await tempvoice.onVoiceState(oldState, newState); } catch (e) { console.error('[tempvoice]', e); }
    try { await require('../src/signalement').onVoiceState(oldState, newState); } catch (e) { console.error('[signalement]', e); }
  },
};
