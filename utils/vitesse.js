// Accélère les échanges avec Discord, bot par bot (attach, juste après new Client()).
const { GuildMemberManager, Collection, GatewayIntentBits } = require('discord.js');
const { Agent } = require(require.resolve('undici', { paths: [require.resolve('@discordjs/rest', { paths: [require.resolve('discord.js')] })] }));

// Une connexion reste ouverte 55 s sans rien envoyer (4 s d'origine) : la réponse suivante part sans refaire toute la connexion.
// La même réserve sert à tous les bots.
const agent = new Agent({ keepAliveTimeout: 55_000, connections: 64 });

// Après une minute sans rien envoyer, la connexion se ferme, et la réponse suivante attendait d'en rouvrir une (un dixième de
// seconde, parfois plus). Une toute petite demande de temps en temps en garde quelques-unes prêtes, pour tous les bots.
const PRETES = 4, TOUTES_LES = 25_000;
let chauffe = null;
function garderPretes(client) {
  if (chauffe) return;
  const api = new URL(client.rest.options.api);
  const tour = () => { for (let k = 0; k < PRETES; k++) agent.request({ origin: api.origin, path: `${api.pathname}/v${client.rest.options.version}/gateway`, method: 'GET' }).then(r => r.body.dump()).catch(() => {}); };
  tour();
  chauffe = setInterval(tour, TOUTES_LES);
  chauffe.unref?.();
}

// La liste complète des membres est tenue à jour par Discord une fois reçue : inutile de la redemander à chaque commande.
const FRESH = 6 * 3600_000;
const fast = new WeakSet();   // clients accélérés
const lists = new WeakMap();  // serveur -> { at, presences, busy }

const fetchMembers = GuildMemberManager.prototype.fetch;
GuildMemberManager.prototype.fetch = function (options) {
  const { client, guild, cache } = this;
  if (!fast.has(client) || !client.options.intents.has(GatewayIntentBits.GuildMembers)) return fetchMembers.call(this, options);
  // Bot pas encore connecté (démarrage, reconnexion) : le shard n'existe pas, on refuse proprement.
  if (!client.isReady?.()) return Promise.reject(new Error('Bot en cours de connexion.'));
  const o = options && typeof options === 'object' ? options : {};
  // Des membres précis, tous déjà connus.
  if (Array.isArray(o.user) && !o.force && !o.withPresences && o.user.every(id => typeof id === 'string' && cache.has(id) && !cache.get(id).partial)) {
    return Promise.resolve(new Collection(o.user.map(id => [id, cache.get(id)])));
  }
  // Seulement la demande de toute la liste : fetch() ou fetch({ withPresences: true }).
  if (options && !(options.constructor === Object && Object.keys(options).every(k => k === 'withPresences'))) return fetchMembers.call(this, options);
  const presences = Boolean(o.withPresences), known = lists.get(guild);
  if (known && (known.presences || !presences)) {
    if (known.busy) return known.busy;
    if (Date.now() - known.at < FRESH && cache.size >= guild.memberCount) return Promise.resolve(cache);
  }
  const entry = { at: 0, presences, busy: null };
  entry.busy = fetchMembers.call(this, options).then(
    all => { entry.at = Date.now(); entry.busy = null; return all; },
    e => { if (lists.get(guild) === entry) lists.delete(guild); throw e; }
  );
  lists.set(guild, entry);
  return entry.busy;
};

// Modifier un message de plus d'une heure trop souvent : Discord répond « attends », parfois très longtemps, et toutes les
// modifications suivantes du salon attendaient derrière. Au-delà de 30 s, celle-ci est abandonnée : la prochaine sera à jour.
const MAX_WAIT = 30_000, waits = new Map();
function giveUp(data) {
  const ms = Math.max(data.sublimitTimeout || 0, data.retryAfter || 0);
  if (data.global || data.method !== 'PATCH' || data.route !== '/channels/:id/messages/:id' || ms < MAX_WAIT) return false;
  if (Date.now() - (waits.get(data.majorParameter) || 0) > 3600_000) {
    if (waits.size > 500) waits.clear();
    waits.set(data.majorParameter, Date.now());
    console.warn(`[discord] salon ${data.majorParameter} : message modifié trop souvent, Discord demande ${Math.round(ms / 1000)} s d'attente.`);
  }
  return true;
}

// Les membres de chaque serveur sont demandés d'avance, un serveur à la fois, une minute après la connexion : la première commande
// qui en a besoin n'attend plus leur arrivée. Pas quand la mémoire manque, ni sur un serveur énorme.
const AVANCE = 20_000, MEMOIRE = 75;
async function membresDavance(client) {
  const bon = () => client.isReady?.() && (require('./memory').state().percent ?? 0) < MEMOIRE;
  for (const guild of [...client.guilds.cache.values()].sort((a, b) => a.memberCount - b.memberCount)) {
    if (!bon()) return;
    if (!guild.available || guild.memberCount > AVANCE || guild.members.cache.size >= guild.memberCount) continue;
    await guild.members.fetch().catch(() => {});
    await new Promise(r => setTimeout(r, 1500));
  }
}

function attach(client) {
  client.rest.options.rejectOnRateLimit ??= giveUp;
  client.rest.setAgent(agent);
  fast.add(client);
  require('./reponse').attach(client);
  if (client.options.intents.has(GatewayIntentBits.GuildMembers)) {
    client.once('clientReady', () => { setTimeout(() => membresDavance(client).catch(() => {}), 60_000 + Math.random() * 60_000).unref?.(); });
  }
  // Nouvelle session : des arrivées et des départs ont pu être manqués, la liste est redemandée.
  client.on('shardReady', () => { for (const g of client.guilds.cache.values()) lists.delete(g); });
  require('./images').attach(client);
}

// Le manager lui-même : mêmes connexions et mêmes réponses en une fois, sans toucher au reste.
function attachManager(client) {
  client.rest.setAgent(agent);
  require('./reponse').attach(client);
  garderPretes(client);
  require('./ouvriers').installer(); // les images des bots se dessinent dans d'autres fils
}

// Écrit tout de suite les données que les bots gardent encore en attente (avant un arrêt ou un redémarrage).
function flushData() {
  for (const fn of globalThis.__botFlushHooks || []) { try { fn(); } catch (e) { console.error('[données]', e.message); } }
}
// Le bot Manager lance ses propres bots : il passe par ici.
const memory = require('./memory');
globalThis.__glowFast = { attach, flushData, publish: require('./slash').publish, options: memory.options, track: memory.track };

module.exports = { attach, attachManager, flushData, giveUp };
