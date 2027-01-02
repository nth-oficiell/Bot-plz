// Toutes les 30 secondes : les relances, les délais des fiches et le classement.
const signalement = require('./signalement');
const classement = require('./classement');
const fiches = require('./fiches');

let timer = null, occupe = false;
async function tour(client, now = Date.now()) {
  for (const guild of client.guilds.cache.values()) {
    if (guild.available === false) continue;
    for (const [nom, fn] of [['relance', signalement.relance], ['délais', fiches.echeances], ['classement', classement.maj]]) {
      try { await fn(guild, now); } catch (e) { console.error(`[tribunal] ${nom}`, e.message); }
    }
  }
}
function lancer(client) {
  clearInterval(timer);
  const passe = () => {
    if (occupe) return;
    occupe = true;
    tour(client).finally(() => { occupe = false; });
  };
  const mien = timer = setInterval(() => {
    // Bot arrêté ou relancé : ce minuteur ne doit pas lui survivre.
    if (!client.token || client.ws?.destroyed) return clearInterval(mien);
    passe();
  }, 30000);
  mien.unref?.();
  passe();
}
module.exports = { tour, lancer };
