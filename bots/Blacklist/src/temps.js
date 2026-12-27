// Blacklist à durée : « blacklist @membre 30j raison ». À la fin, la personne sort de la liste et ses bans sont levés.
const DAY = 86400000;
const UNIT = { h: 3600000, j: DAY, d: DAY, sem: 7 * DAY, semaine: 7 * DAY, semaines: 7 * DAY, mois: 30 * DAY };

// « 12h », « 30j », « 2sem », « 1mois » : au moins 1 h, au plus 2 ans. Renvoie null si ce n'est pas une durée.
function parse(token) {
  const m = /^(\d{1,3})(h|j|d|sem|semaines?|mois)$/i.exec(String(token || '').trim());
  const ms = m ? Number(m[1]) * UNIT[m[2].toLowerCase()] : 0;
  return ms >= 3600000 && ms <= 730 * DAY ? ms : null;
}
const at = until => `<t:${Math.floor(until / 1000)}:f> (<t:${Math.floor(until / 1000)}:R>)`;

async function lift(client, id) {
  delete client.db[id];
  client.saveDB();
  for (const guild of client.guilds.cache.values()) {
    // Seulement les bans posés par ce bot : un ban du serveur reste.
    const ban = await guild.bans.fetch({ user: id, force: true }).catch(() => null);
    const entry = ban && await byUs(client, guild, id);
    if (entry) await guild.bans.remove(id, 'Fin de la blacklist').catch(() => {});
  }
}
// Le journal du serveur dit qui a banni. Illisible ou trop vieux : on compare la raison gardée au moment du ban.
async function byUs(client, guild, id) {
  const logs = await guild.fetchAuditLogs({ type: 22, limit: 100 }).catch(() => null);
  const found = logs?.entries.find(e => e.targetId === id || e.target?.id === id);
  return found ? found.executorId === client.user.id : true;
}

let timer = null;
async function tick(client, now = Date.now()) {
  for (const [id, e] of Object.entries(client.db || {})) {
    if (!e?.until || e.until > now) continue;
    await lift(client, id);
    console.log(`[blacklist] fin de la blacklist de ${id}`);
  }
}
function start(client) {
  clearInterval(timer);
  timer = setInterval(() => {
    if (client.ws.destroyed) return clearInterval(timer);
    tick(client).catch(e => console.error('[blacklist]', e.message));
  }, 60000);
  timer.unref?.();
}

module.exports = { parse, at, tick, start };
