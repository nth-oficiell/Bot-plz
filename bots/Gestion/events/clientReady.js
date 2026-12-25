const giveaway = require('../src/giveaway');
const tempvoice = require('../src/tempvoice');

module.exports = {
  name: 'clientReady',
  async execute(client) {
    try { require('../src/voicestats').resume(client); } catch (e) { console.error('[voicestats]', e); }
    try { require('../src/live').start(client); } catch (e) { console.error('[live]', e); }
    giveaway.start(client);
    try { require('../src/salonsroles').start(client); } catch (e) { console.error('[temprole]', e); }
    require('../src/invites').init(client).catch((e) => console.error('[invites]', e));
    try { require('../src/compteur').start(client); } catch (e) { console.error('[compteur]', e); }
    try { require('../src/owner').start(client); } catch (e) { console.error('[status]', e); }
    try { await tempvoice.sweep(client); } catch (e) { console.error('[tempvoice sweep]', e); }
    try { require('../src/tempbans').restore(client); } catch (e) { console.error('[tempban]', e); }
  },
};
