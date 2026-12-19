const web = require('../src/web');

module.exports = {
  name: 'clientReady',
  once: true,
  async execute(client, sub) {
    web.start(sub);
  },
};
