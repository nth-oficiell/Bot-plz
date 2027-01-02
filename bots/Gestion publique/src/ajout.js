// Seul l'owner principal peut ajouter le bot sur un serveur : ailleurs, le bot s'en va et lui dit pourquoi en privé.
// Fichier identique dans Gestion, Gestion publique et Gestion V4.
const { AuditLogEvent } = require('discord.js');
const { clean, note } = require('./kit');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Qui vient d'ajouter CE bot, d'après les logs du serveur (ils arrivent parfois une seconde après). null : impossible à savoir.
async function inviter(guild, { tries = 4, wait = 800 } = {}) {
  const me = guild.client.user.id;
  for (let n = 0; n < tries; n++) {
    if (n) await pause(wait);
    try {
      const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 10 });
      // Jamais la ligne d'un autre bot : elle ferait accuser quelqu'un d'autre.
      const e = logs.entries.find((x) => x.targetId === me && Date.now() - x.createdTimestamp < 120000);
      if (e) return e.executorId || e.executor?.id || null;
    } catch (e) { if (e.code === 50013) return null; } // pas la permission « Voir les logs du serveur »
  }
  return null;
}

// true : le bot reste. false : il est parti, et l'owner principal est prévenu.
async function check(guild, primary, opts) {
  if (!primary) return true;
  const by = await inviter(guild, opts);
  if (by ? by === primary : guild.ownerId === primary) return true;
  console.log(`[ajout] ${guild.name} (${guild.id}) : pas ajouté par l'owner principal, je quitte.`);
  const name = clean(guild.name, 100);
  await guild.leave().catch((e) => console.warn('[ajout] départ impossible :', e.message));
  const user = await guild.client.users.fetch(primary).catch(() => null);
  await user?.send(by
    ? note(`J’ai quitté **${name}** : <@${by}> m’y avait ajouté, et toi seul peux le faire.`)
    : note(`J’ai quitté **${name}** : je n’ai pas pu voir qui m’y avait ajouté.`, 'Si c’était toi, ajoute-moi encore en laissant cochée la permission « Voir les logs du serveur ».')).catch(() => {});
  return false;
}

module.exports = { check, inviter };
