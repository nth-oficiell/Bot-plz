const giveaway = require('../src/giveaway');
const tempvoice = require('../src/tempvoice');

module.exports = {
  name: 'clientReady',
  async execute(client) {
    giveaway.start(client);
    try { await tempvoice.sweep(client); } catch (e) { console.error('[tempvoice sweep]', e); }
  },
};
