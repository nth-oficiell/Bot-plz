const { Events } = require('discord.js');
const { getDb, saveDb } = require('../utils/db.js');
const invites = require('../utils/invites.js');

async function sweepMutes(client) {
  const db = getDb();
  const now = Date.now();
  let changed = false;
  for (const [userId, m] of Object.entries(db.mutes || {})) {
    if (!m.expiresAt || m.expiresAt > now) continue;
    if (db.muteRole) {
      for (const guild of client.guilds.cache.values()) {
        const member = await guild.members.fetch(userId).catch(() => null);
        if (member && member.roles.cache.has(db.muteRole)) await member.roles.remove(db.muteRole).catch(() => {});
      }
    }
    delete db.mutes[userId];
    changed = true;
  }
  if (changed) saveDb(db);
}

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    invites.start(client);
    sweepMutes(client).catch(() => {});
    const h = setInterval(() => {
      if (!client.isReady()) return clearInterval(h);
      sweepMutes(client).catch(() => {});
    }, 60 * 1000);
  }
};
