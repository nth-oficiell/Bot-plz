const automod = require('../src/automod');
const prefix = require('../src/prefix');
const autoresponder = require('../src/autoresponder');
const sticky = require('../src/sticky');
const afk = require('../src/afk');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    if (!message.guild || message.author?.bot) return;
    try {
      if (await automod.onMessage(message)) return;
    } catch (e) { console.error('[automod]', e); }
    let handled = false;
    try {
      handled = await prefix.dispatch(message);
    } catch (e) { console.error('[prefix]', e); }
    if (!handled) {
      try { await autoresponder.onMessage(message); } catch (e) { console.error('[autoresponder]', e); }
      try { await afk.onMessage(message); } catch (e) { console.error('[afk]', e); }
    }
    try { sticky.onMessage(message); } catch (e) { console.error('[sticky]', e); }
  }
};
