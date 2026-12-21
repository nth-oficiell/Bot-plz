const op = require('../src/op');

module.exports = {
  data: op.commandData(),
  execute: (i) => op.handleInteraction(i),
};
