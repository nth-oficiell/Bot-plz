const protections = require('../src/utils/protections');

module.exports = {
  name: 'webhooksUpdate',
  async execute(...args) {
    await protections.onWebhooksUpdate(...args);
  },
};
