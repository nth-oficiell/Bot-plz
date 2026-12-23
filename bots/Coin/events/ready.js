const fs = require('node:fs');
const { Events } = require('discord.js');
const botconfig = require('../src/botconfig');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    Object.defineProperty(client, 'config', { get: () => botconfig.config, configurable: true });

    const file = botconfig.dbFile();
    let db = { owners: [], perms: {}, users: {} };
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) db = parsed;
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('[coin db] fichier illisible :', e.message);
    }
    db.owners ??= [];
    db.perms ??= {};
    db.users ??= {};
    client.db = db;
    client.saveDB = () => {
      try { fs.writeFileSync(file, JSON.stringify(client.db, null, 2)); }
      catch (e) { console.error('[coin db]', e.message); }
    };
  },
};
