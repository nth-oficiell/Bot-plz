// Apparence des messages d'un bot, serveur par serveur (réglée sur le site) : couleur, texte du bas, envoi silencieux.
// On passe par le client REST : tous les bots en profitent, sans toucher à leurs messages un par un.
// Les containers n'ont pas de couleur de base : celle du site s'applique à tous ceux qui n'en ont pas.
// Un container qui a déjà la sienne (créateur de messages, embed réglé par le client) la garde.
const OLD_COLOR = 0x6366f1; // couleur de base des copies de bots pas encore passées par /sync
const SILENT = 1 << 12;
const FOOTER = '-# © Glow Bots';
// Ces bots n'ont pas de texte de base en bas de leurs messages.
const PLAIN = new Set(['Event', 'Coin']);

function restyle(components, look, plain) {
  return components.map(c => {
    if (c?.type !== 17) return c;
    const out = { ...c };
    if (look.color && (out.accent_color == null || out.accent_color === OLD_COLOR)) out.accent_color = parseInt(look.color.slice(1), 16);
    if (look.footer) {
      const at = (out.components || []).findLastIndex(x => x?.type === 10 && String(x.content).startsWith('-# ') && x.content.endsWith('© Glow Bots'));
      out.components = [...(out.components || [])];
      if (at >= 0) out.components[at] = { ...out.components[at], content: `-# ${look.footer} · ${out.components[at].content.slice(3)}` };
      else if (plain) out.components.push({ type: 10, content: `-# ${look.footer} · ${FOOTER.slice(3)}` });
    }
    return out;
  });
}

function styleBody(body, look, plain, canSilence) {
  if (!body || typeof body !== 'object') return body;
  // Réponse à une interaction : le message est dans « data ».
  if (body.data && typeof body.data === 'object') return { ...body, data: styleBody(body.data, look, plain, false) };
  if (!Array.isArray(body.components) && !('content' in body)) return body;
  const out = { ...body };
  if (Array.isArray(out.components)) out.components = restyle(out.components, look, plain);
  if (canSilence && look.silent) out.flags = Number(out.flags || 0) | SILENT;
  return out;
}

function attach(client, sub, lookOf) {
  if (typeof client.rest?.request !== 'function') return;
  const plain = PLAIN.has(sub.product);
  const tokens = new Map(); // jeton d'interaction -> serveur
  client.on('interactionCreate', i => {
    if (!i.guildId || !i.token) return;
    tokens.set(i.token, i.guildId);
    if (tokens.size > 500) tokens.delete(tokens.keys().next().value);
  });
  const request = client.rest.request.bind(client.rest);
  client.rest.request = options => {
    try {
      const route = String(options?.fullRoute || '');
      const ch = /^\/channels\/(\d+)\/messages(?:\/\d+)?$/.exec(route);
      const it = /^\/(?:interactions|webhooks)\/\d+\/([^/?]+)/.exec(route);
      const gid = ch ? client.channels?.cache?.get(ch[1])?.guildId : it ? tokens.get(decodeURIComponent(it[1])) : null;
      const look = gid && options.body ? lookOf(gid) : null;
      if (look && (look.color || look.footer || look.silent)) {
        return request({ ...options, body: styleBody(options.body, look, plain, Boolean(ch) && options.method === 'POST') });
      }
    } catch (e) { console.error('[apparence]', e.message); }
    return request(options);
  };
}

module.exports = { attach, styleBody };
