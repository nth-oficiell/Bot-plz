// Charge le reglage par defaut des commandes publiques des le demarrage.
require('../src/publicdefault');

module.exports = {
  name: 'clientReady',
  once: true,
  async execute() {},
};
