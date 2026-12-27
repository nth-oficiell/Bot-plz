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
    let dirty = false, timer = null;
    const flush = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      // Bot arrêté : une partie ou un minuteur encore en cours écrirait les anciens comptes par-dessus les nouveaux.
      if (client.ws.destroyed) { flushHooks.delete(flush); return; }
      if (!dirty) return;
      dirty = false;
      // Écrit à côté puis renomme : une coupure en pleine écriture ne perd pas tous les comptes.
      try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(client.db)); fs.renameSync(`${file}.tmp`, file); }
      catch (e) { console.error('[coin db]', e.message); }
    };
    // Écritures regroupées : plusieurs gains rapprochés ne font qu'une seule écriture.
    client.saveDB = () => { dirty = true; timer ||= setTimeout(flush, 300); };
    // Écrit aussi avant un arrêt ou un redémarrage.
    const flushHooks = (globalThis.__botFlushHooks ||= new Set());
    if (!globalThis.__botFlushHooked) {
      globalThis.__botFlushHooked = true;
      process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
    }
    flushHooks.add(flush);
    require('../src/emojis').load(client).catch(e => console.error('[emojis]', e.message));
    try { profile.start(client); } catch (e) { console.error('[profile]', e); }
    require('../src/rp/more').resume(client).catch(e => console.error('[giveaway]', e.message));
  },
};
