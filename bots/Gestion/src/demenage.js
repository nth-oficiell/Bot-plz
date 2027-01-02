// Les protections de +secur sont passées dans le bot Shield : les anciennes commandes le disent, et le propriétaire du bot
// est prévenu une seule fois s'il avait des protections allumées sur un serveur sans Shield (elles s'y arrêtent).
const store = require('./store');
const botconfig = require('./botconfig');
const globalcfg = require('./globalcfg');

// Anciennes commandes et leurs alias.
const OLD = new Set(['secur', 'secu', 'security', 'antiadmin', 'antiban', 'antibot', 'antidown', 'antieveryone', 'antiupdate', 'antiwebhook',
  'antichannel', 'antirole', 'antilink', 'al', 'punition', 'punish', 'sanction', 'server', 'bypass', 'agecompte', 'securite']);
const NOTICE = 'Les protections sont maintenant dans le bot Shield : `&secur`.';
const isOld = (cmd) => OLD.has(cmd);
const answer = () => {
  const { card, V2 } = require('./ui');
  return { components: [card(null, [NOTICE])], flags: V2, allowedMentions: { parse: [] } };
};

function hadProtections(guildId) {
  const raid = store.peek(guildId, 'raid') || {}, am = store.peek(guildId, 'automod') || {};
  return Boolean(Object.values(raid.flags || {}).some(Boolean) || raid.locked || raid.minAge || am.antilink || am.antiinvite);
}

async function warn(client) {
  if (globalcfg.get().protectionsPrevenu) return;
  const lost = [...client.guilds.cache.values()].filter((g) => hadProtections(g.id) && !globalThis.__glowSecur?.shieldOn(g.id));
  // Noté avant l'envoi : des messages privés fermés ne doivent pas le faire recommencer à chaque démarrage.
  globalcfg.set({ protectionsPrevenu: true });
  const owner = botconfig.get().ownerId;
  if (!lost.length || !owner) return;
  const names = lost.slice(0, 10).map((g) => `**${g.name}**`).join(', ');
  const { card, V2 } = require('./ui');
  const text = [`## Protections déplacées`, `Les protections de +secur sont maintenant dans le bot Shield. Elles ne sont plus actives sur : ${names}${lost.length > 10 ? ` et ${lost.length - 10} autres` : ''}.`,
    'Ajoute un bot Shield sur ces serveurs pour les retrouver : tes réglages seront repris.'];
  await client.users.send(owner, { components: [card(null, text)], flags: V2 }).catch(() => {});
}

// Plus tard : au démarrage, les Shield ne sont pas forcément encore en ligne.
function schedule(client) {
  setTimeout(() => warn(client).catch((e) => console.error('[protections]', e)), 2 * 60000).unref?.();
}

module.exports = { OLD, NOTICE, isOld, answer, warn, schedule };
