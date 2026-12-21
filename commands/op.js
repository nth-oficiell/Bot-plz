const op = require('../utils/op');

module.exports = {
  data: op.commandData(),
  execute: (i) => op.handleInteraction(i),
};
