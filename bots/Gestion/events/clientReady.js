const giveaway = require('../src/giveaway');

module.exports = {
  name: 'clientReady',
  async execute(client) {
    giveaway.start(client);
  },
};
