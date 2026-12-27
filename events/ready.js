const { Events, ActivityType } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2 } = require('../utils/ui');
const runner = require('../utils/runner');
const clientRole = require('../utils/clientrole');
const errorlog = require('../utils/errorlog');
const blacklist = require('../utils/blacklist');

const stream = config.stream ?? { enabled: true, url: 'https://www.twitch.tv/airoytb' };
let lastPresence = null;

function updatePresence(client) {
  try {
    if (stream.enabled === false) {
      if (lastPresence === 'off') return;
      lastPresence = 'off';
      return client.user.setPresence({ status: 'online', activities: [] });
    }
    const active = data.subs.filter(s => !s.expired);
    const clients = new Set(active.map(s => s.ownerId)).size;
    const bots = active.length;
    const name = `${clients} client${clients > 1 ? 's' : ''} & ${bots} bot${bots > 1 ? 's' : ''}`;
    // Ne renvoie la presence que si le texte a change (evite un appel passerelle inutile chaque minute).
    if (lastPresence === name) return;
    lastPresence = name;
    client.user.setPresence({
      status: 'online',
      activities: [{
        name,
        type: ActivityType.Streaming,
        url: stream.url
      }]
    });
  } catch (e) { console.error('[presence]', e.message); }
}

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(c, client) {
    console.log(`Manager connecté : ${client.user.tag}`);
    errorlog.setClient(client);
    require('../utils/botlog').setClient(client);
    blacklist.register('manager', client);
    blacklist.attach(client);
    try {
      require('../utils/githublog').start(client).catch(e => console.error('[githublog]', e.message));
    } catch (e) { console.error('[githublog]', e.message); }
    await require('../utils/emojis').load(client).catch(e => console.error('[emojis]', e.message));
    const body = [...client.commands.values()].map(x => x.data.toJSON());
    try {
      let cmds = null;
      if (config.guildId) {
        const g = client.guilds.cache.get(config.guildId);
        if (!g) console.error(`[commandes] Serveur ${config.guildId} introuvable : le bot n'y est pas.`);
        else cmds = g.commands;
      } else cmds = client.application.commands;
      if (cmds) {
        // N'enregistre les commandes que si elles ont change (evite un PUT inutile a chaque demarrage).
        // ApplicationCommand#equals compare proprement (toJSON peut contenir des BigInt).
        let same = false;
        try {
          const existing = await cmds.fetch();
          same = existing.size === body.length && body.every(p => {
            const cur = existing.find(e => e.name === p.name && e.type === (p.type ?? 1));
            return cur && cur.equals(p, true);
          });
        } catch {}
        if (same) console.log(`[commandes] ${body.length} commandes à jour`);
        else {
          await cmds.set(body);
          console.log(`[commandes] ${body.length} commandes enregistrées : ${body.map(x => x.name).join(', ')}`);
        }
      }
    } catch (e) {
      console.error('[commandes] Échec de l\'enregistrement :', e.rawError ? JSON.stringify(e.rawError) : e.message);
    }

    updatePresence(client);
    setInterval(() => updatePresence(client), 60 * 1000);

    runner.startAll();

    // Panneau web de gestion des bots (site sur l'IP de l'hebergeur, connexion Discord OAuth2).
    try {
      Promise.resolve((require('../utils/monitor').start(client), require('../utils/webpanel').start(client))).catch(e => console.error('[web]', e.message));
    } catch (e) { console.error('[web]', e.message); }

    const syncRole = () => clientRole.sync(client).catch(e => console.error('[clientrole]', e.message));
    syncRole();
    // Panier oublié, avis après une semaine, place sur le VPS : ces lignes avaient disparu lors d'un envoi de fichiers.
    try { require('../utils/rewards').startCartReminders(client, require('../utils/shop').sessions); } catch (e) { console.error('[panier]', e.message); }
    try { require('../utils/rewards').startSurvey(client); } catch (e) { console.error('[enquete]', e.message); }
    try { require('../utils/vpswatch').start(client); } catch (e) { console.error('[vps]', e.message); }
    try { require('../utils/gifts').startScheduler(client); } catch (e) { console.error('[drops]', e.message); }
    // Le role client change rarement : une verification toutes les 5 minutes suffit.
    setInterval(syncRole, 5 * 60 * 1000);

    setInterval(async () => {
      const now = Date.now();
      for (const s of data.subs) {
        if (s.expired || s.expiresAt > now) continue;
        s.expired = true;
        try { require('../utils/botlog').log('expire', { sub: s }); } catch {}
        runner.stop(s.id);
        s.token = null;
        save();
        runner.writeConfig(s);
        try {
          const u = await client.users.fetch(s.ownerId);
          await u.send(v2([
            text('## Abonnement expiré'),
            sep(),
            text(`Votre bot n°${s.id} (**${s.product}**) a expiré. Utilisez \`/renewbot\` pour le renouveler.`)
          ]));
        } catch {}
      }
      const day = 24 * 60 * 60 * 1000;
      for (const s of data.subs) {
        if (s.expired || s.expiresAt <= now || s.suspended) continue;
        const left = s.expiresAt - now;
        let remind = null;
        if (left <= 7 * day && left > day && !s.reminded3) {
          s.reminded3 = true;
          remind = `Votre bot n°${s.id} (**${s.product}**) expire dans moins de 7 jours (<t:${Math.floor(s.expiresAt / 1000)}:R>). Pensez à le renouveler avec \`/renewbot\`.`;
        } else if (left <= day && !s.reminded1) {
          s.reminded1 = true;
          remind = `Votre bot n°${s.id} (**${s.product}**) expire dans moins de 24 heures (<t:${Math.floor(s.expiresAt / 1000)}:R>). Renouvelez-le avec \`/renewbot\` pour éviter l'arrêt.`;
        }
        if (!remind) continue;
        save();
        try {
          const u = await client.users.fetch(s.ownerId);
          await u.send(v2([text('## Abonnement bientôt expiré'), sep(), text(remind)]));
        } catch {}
      }
    }, 60 * 1000);
  }
};
