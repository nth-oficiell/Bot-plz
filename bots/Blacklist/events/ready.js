const fs = require('fs');
const path = require('path');
const { Events, Collection } = require('discord.js');
const botconfig = require('../src/botconfig');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    Object.defineProperty(client, 'config', { get: () => botconfig.config, configurable: true });

    const file = botconfig.dbFile();
    if (!fs.existsSync(file)) fs.writeFileSync(file, '{}', 'utf-8');
    let loaded = {};
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8') || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) loaded = parsed;
      else console.error('[blacklist db] contenu invalide, base reinitialisee.');
    } catch (e) {
      // La prochaine sauvegarde écraserait le fichier : on en garde une copie.
      console.error('[blacklist db] fichier illisible, copie gardée :', e.message);
      try { fs.renameSync(file, `${file}.abime-${Date.now()}`); } catch {}
    }
    client.db = loaded;
    // Sauvegarde regroupee : evite une ecriture disque complete a chaque commande.
    let timer = null;
    let dirty = false;
    const flush = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      // Bot arrêté : ne pas écrire l'ancienne liste par-dessus la nouvelle.
      if (client.ws.destroyed) { flushHooks.delete(flush); return; }
      if (!dirty) return;
      dirty = false;
      // Écrit à côté puis renomme : une coupure en pleine écriture ne perd pas toute la blacklist.
      try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(client.db)); fs.renameSync(`${file}.tmp`, file); } catch (e) { console.error('[blacklist db]', e.message); }
    };
    client.saveDB = () => {
      dirty = true;
      if (timer) return;
      timer = setTimeout(flush, 300);
    };
    const flushHooks = (globalThis.__botFlushHooks ||= new Set());
    if (!globalThis.__botFlushHooked) {
      globalThis.__botFlushHooked = true;
      process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
    }
    flushHooks.add(flush);

    const commands = new Collection();
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'src', 'commands')).filter(f => f.endsWith('.js'))) {
      const c = require(`../src/commands/${f}`);
      commands.set(c.name, c);
    }
    client.commands = commands;
    require('../src/temps').start(client);
  },
};
