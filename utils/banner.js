// Bannière du serveur Discord, affichée en fond du panel web.
// Lue avec l'invitation (webPanel.bannerInvite dans config.js, « glowbots » par défaut) :
// si la bannière change sur Discord, le site suit tout seul en moins de 30 minutes.
const DEFAULT_INVITE = 'glowbots';
const OK_MS = 30 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;
let cache = { url: null, icon: null, until: 0 };
let pending = null;

function inviteCode() {
  let raw = '';
  try { raw = String(require('../config').webPanel?.bannerInvite || ''); } catch {}
  const code = (raw.trim().match(/([\w-]+)\/?$/) || [])[1];
  return code || DEFAULT_INVITE;
}

// Image fixe seulement : une bannière animée en plein écran ferait ramer le site.
const imageOf = g => {
  const o = { extension: 'webp', forceStatic: true, size: 2048 };
  return g?.bannerURL?.(o) || g?.splashURL?.(o) || g?.discoverySplashURL?.(o) || null;
};

async function refresh(client) {
  try {
    const invite = await client.fetchInvite(inviteCode());
    const url = imageOf(invite.guild) || imageOf(client.guilds.cache.get(invite.guild?.id));
    if (!url) console.warn('[web] Le serveur de l\'invitation n\'a pas de bannière : fond normal gardé.');
    const g = invite.guild || client.guilds.cache.get(invite.guild?.id);
    const icon = g?.iconURL?.({ extension: 'png', size: 512, forceStatic: true }) || null;
    cache = { url, icon, until: Date.now() + OK_MS };
  } catch (e) {
    console.warn(`[web] Bannière du serveur illisible (${e.message}).`);
    cache = { url: cache.url, icon: cache.icon, until: Date.now() + RETRY_MS };
  }
}

// Ne bloque jamais le site plus de 2 secondes : au pire, la bannière arrive au chargement suivant.
async function url(client) {
  if (!client?.fetchInvite) return cache.url;
  if (Date.now() >= cache.until) {
    pending ||= refresh(client).finally(() => { pending = null; });
    if (!cache.url) await Promise.race([pending, new Promise(r => setTimeout(r, 2000))]);
  }
  return cache.url;
}

// L'icône du même serveur (pour le statut Discord de l'appli), lue en même temps que la bannière.
const icon = () => cache.icon;

module.exports = { url, icon };
