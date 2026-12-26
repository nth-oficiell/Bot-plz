const giveaway = require('../src/giveaway');
const tempvoice = require('../src/tempvoice');

module.exports = {
  name: 'clientReady',
  async execute(client) {
    try { await require('../src/appemojis').install(client); } catch (e) { console.error('[emojis]', e); }
    giveaway.start(client);
    try { require('../src/salonsroles').start(client); } catch (e) { console.error('[temprole]', e); }
    require('../src/invites').init(client).catch((e) => console.error('[invites]', e));
    try { require('../src/compteur').start(client); } catch (e) { console.error('[compteur]', e); }
    try { require('../src/owner').start(client); } catch (e) { console.error('[status]', e); }
    try { await tempvoice.sweep(client); } catch (e) { console.error('[tempvoice sweep]', e); }
    client.cmdStats = (gid, n) => require('../src/cmdstats').series(gid, n);
    try { require('../src/communaute').startBumpTimer(client); require('../src/staff').restore(client); require('../src/quota').start(client); } catch (e) { console.error('[communaute/staff]', e); }
    try { require('../src/annonces').start(client); } catch (e) { console.error('[annonces]', e); }
    try { require('../src/programmes').restore(client); } catch (e) { console.error('[programmes]', e); }
    try { require('../src/social').restore(client); } catch (e) { console.error('[rappels]', e); }
    try { require('../src/tempbans').restore(client); } catch (e) { console.error('[tempban]', e); }
  },
};
