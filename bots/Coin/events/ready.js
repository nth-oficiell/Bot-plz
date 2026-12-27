const fs = require('node:fs');
const path = require('node:path');
const { Events } = require('discord.js');
const botconfig = require('../src/botconfig');
const profile = require('../src/profile');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    Object.defineProperty(client, 'config', { get: () => botconfig.get(), configurable: true });

    const dir = path.join(__dirname, '..', 'data');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'coin.json');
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
    require('../src/rp/base').apply(db.base);
    client.db = db;
    client.saveDB = () => {
      try { fs.writeFileSync(file, JSON.stringify(client.db, null, 2)); }
      catch (e) { console.error('[coin db]', e.message); }
    };
    require('../src/emojis').load(client).catch(e => console.error('[emojis]', e.message));
    try { profile.start(client); } catch (e) { console.error('[profile]', e); }
  },
};
