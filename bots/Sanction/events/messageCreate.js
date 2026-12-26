const prefix = require('../utils/prefix');

module.exports = {
  name: 'messageCreate',
  execute: (message, client) => prefix.onMessage(message, client),
};
