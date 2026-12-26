const db = require('../src/lib/db');

module.exports = {
  name: 'channelDelete',
  async execute(channel) {
    const data = db.get();
    let changed = false;
    if (data.temp[channel.id]) { delete data.temp[channel.id]; changed = true; }
    if (data.generators[channel.guildId] === channel.id) { delete data.generators[channel.guildId]; changed = true; }
    if (changed) db.save();
  },
};
