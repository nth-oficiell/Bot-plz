const runtime = require('../src/runtime');

module.exports = {
  name: 'interactionCreate',
  async execute(i) {
    try {
      if (i.isMessageComponent() || i.isModalSubmit()) await runtime.onComponent(i);
    } catch (err) { console.error(err); }
  },
};
