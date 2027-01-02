const { slash } = require('../src/runtime');
module.exports = slash(require('../src/commands/protections').find((c) => c.name === 'antieveryone'));
