const config = require('../config');
const { data, save } = require('./db');

const lastCheck = new Map();
const warned = new Set();
const warnOnce = (k, msg) => { if (!warned.has(k)) { warned.add(k); console.error(`[clientrole] ${msg}`); } };

function findGuild(client) {
  if (config.guildId) return client.guilds.cache.get(config.guildId);
  return client.guilds.cache.find(g => g.roles.cache.has(config.clientRoleId));
}

async function sync(client) {
  const roleId = config.clientRoleId;
  if (!roleId) return warnOnce('cfg', "clientRoleId absent de config.js : ajoutez clientRoleId: \"1582773516674269224\".");
  const guild = findGuild(client);
  if (!guild) return warnOnce('guild', `Aucun serveur contenant le rôle ${roleId} (le manager est-il dans le bon serveur ?).`);
  data.roleGiven ??= {};

  const now = Date.now();
  const wanted = new Set(data.subs.filter(s => !s.expired && s.expiresAt > now).map(s => s.ownerId));

  for (const uid of wanted) {
    if (now - (lastCheck.get(uid) ?? 0) < 10 * 60 * 1000) continue;
    lastCheck.set(uid, now);
    try {
      const m = await guild.members.fetch(uid);
      if (!m.roles.cache.has(roleId)) {
        await m.roles.add(roleId, 'Possède un bot');
        console.log(`[clientrole] rôle ajouté à ${m.user.username} (${uid})`);
      }
      if (data.roleGiven[uid] !== true) {
        data.roleGiven[uid] = true;
        save();
      }
    } catch (e) {
      if (e.code === 10007) warnOnce('nm' + uid, `${uid} n'est pas dans le serveur ${guild.name}.`);
      else if (e.code === 50013 || e.code === 403) console.error(`[clientrole] ajout impossible pour ${uid} :`, e.message, '(vérifiez la permission Gérer les rôles et que le rôle du manager est au-dessus du rôle client)');
      else {
        // Erreur reseau / temporaire : on reessaiera au prochain passage au lieu d'attendre 10 minutes.
        console.error(`[clientrole] ajout impossible pour ${uid} :`, e.message);
        lastCheck.delete(uid);
      }
    }
  }

  for (const uid of Object.keys(data.roleGiven)) {
    if (wanted.has(uid)) continue;
    try {
      const m = await guild.members.fetch(uid);
      if (m.roles.cache.has(roleId)) {
        await m.roles.remove(roleId, 'Plus aucun bot actif');
        console.log(`[clientrole] rôle retiré à ${m.user.username} (${uid})`);
      }
    } catch (e) {
      if (e.code === 10007) { /* membre parti : on retire quand meme de la liste */ }
      else if (e.code === 50013 || e.code === 403) { console.error(`[clientrole] retrait impossible pour ${uid} :`, e.message, '(vérifiez la permission Gérer les rôles et que le rôle du manager est au-dessus du rôle client)'); continue; }
      else { console.error(`[clientrole] retrait impossible pour ${uid} :`, e.message); continue; }
    }
    delete data.roleGiven[uid];
    lastCheck.delete(uid);
    save();
  }
}

module.exports = { sync };
