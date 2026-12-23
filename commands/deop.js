const op = require('../utils/op');

module.exports = {
  data: op.commandData('deop'),
  execute: (i) => op.handleInteraction(i, 'deop'),
};
