const { slash } = require('../src/runtime');
module.exports = slash(require('../src/commands/outils').find((c) => c.name === 'agecompte'));
