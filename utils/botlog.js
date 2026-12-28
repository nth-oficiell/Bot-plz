// Salon de logs des bots (/botlogs) : toutes les actions faites sur les bots, envoyées par le manager.
// Les tokens ne sont JAMAIS écrits dans les logs : on note seulement qu'un token a été configuré.
const { data, save } = require('./db');
const { text, sep, v2 } = require('./ui');

let manager = null;
const queue = [];
let sending = false;

const KINDS = {
  create: '🆕 Bot créé',
  renew: '🔁 Abonnement renouvelé',
  duration: '⏳ Durée modifiée',
  token: '🔑 Token configuré',
  start: '▶️ Bot démarré',
  restart: '🔄 Bot redémarré',
  stop: '⏹️ Bot arrêté',
  status: '💬 Statut modifié',
  update: '📦 Code mis à jour',
  delete: '🗑️ Bot supprimé',
  expire: '⌛ Abonnement expiré',
  guild_add: '📥 Ajouté sur un serveur',
  guild_remove: '📤 Retiré d\'un serveur',
  command: '⌨️ Commande',
  web: '🌐 Panneau web',
};

const channelId = () => data.settings?.botLogChannel || null;
function setChannel(id) {
  data.settings ??= {};
  if (id) data.settings.botLogChannel = String(id);
  else delete data.settings.botLogChannel;
  save();
}

function setClient(client) { manager = client; }

const subLine = s => s ? `**${s.product}** n°${s.id}${s.name ? ` (${s.name})` : ''} · propriétaire <@${s.ownerId}>` : null;

// kind : une clé de KINDS. opts : { actor (id), sub, lines: [] }.
function log(kind, opts = {}) {
  try {
    if (!channelId() || !manager) return;
    if (queue.length > 300) return;
    const lines = [];
    if (opts.sub) lines.push(subLine(opts.sub));
    for (const l of opts.lines || []) if (l) lines.push(String(l));
    if (opts.actor) lines.push(`-# Par <@${opts.actor}> (\`${opts.actor}\`)`);
    lines.push(`-# <t:${Math.floor(Date.now() / 1000)}:f>`);
    queue.push(v2([text(`### ${KINDS[kind] || kind}`), sep(), text(lines.join('\n').replace(/[A-Za-z\d_-]{23,28}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}/g, '[token masqué]').slice(0, 3500))]));
    pump();
  } catch {}
}

async function pump() {
  if (sending) return;
  sending = true;
  try {
    while (queue.length) {
      const id = channelId();
      const ch = id && (manager.channels.cache.get(id) || await manager.channels.fetch(id).catch(() => null));
      const payload = queue.shift();
      if (!ch?.send) { queue.length = 0; break; }
      await ch.send({ ...payload, allowedMentions: { parse: [] } }).catch(() => {});
      await new Promise(r => setTimeout(r, 700));
    }
  } finally { sending = false; }
}

// Bot ajouté ou retiré d'un serveur (manager, bots clients et bots perso).
function attachGuilds(client) {
  if (!client || typeof client.on !== 'function' || client.__glowBotLogAttached) return;
  client.__glowBotLogAttached = true;
  const who = () => {
    const s = (data.subs || []).find(x => x.appId && client.user && String(x.appId) === client.user.id);
    return { sub: s || null, label: client.user ? `Bot **${client.user.tag}** (\`${client.user.id}\`)` : 'Bot' };
  };
  const line = g => `Serveur **${g.name || g.id}** (\`${g.id}\`) · ${Number(g.memberCount) || 0} membres`;
  client.on('guildCreate', g => { const w = who(); log('guild_add', { sub: w.sub, lines: [w.label, line(g)] }); });
  client.on('guildDelete', g => { if (g.available === false) return; const w = who(); log('guild_remove', { sub: w.sub, lines: [w.label, line(g)] }); });
}

globalThis.__glowBotLog = { log, attachGuilds };

module.exports = { KINDS, log, setClient, setChannel, channelId, attachGuilds };
