// Les liens d'images envoyées sur Discord (cdn.discordapp.com/attachments/...?ex=...) portent une signature qui expire après
// un jour environ. Périmée, l'image reste cassée ; sans signature, Discord met lui-même une adresse valable à l'affichage.
// Tous les bots passent par ici : bienvenue, tickets, +help, +prison... et les images choisies par les clients.
const LINK = /^https:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)(\/attachments\/\d+\/\d+\/[^?#]+)\?(.*)$/;
const MARGIN = 3600 * 1000; // une image envoyée juste avant l'heure limite doit encore s'afficher

function lasting(url, now = Date.now()) {
  const m = LINK.exec(url);
  if (!m) return url;
  const end = parseInt(new URLSearchParams(m[2]).get('ex') || '', 16) * 1000;
  return end > now + MARGIN ? url : `https://cdn.discordapp.com${m[1]}`;
}

// Change les liens périmés dans le corps d'une demande : seulement les champs « url », pas le texte des messages.
function repair(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 12) return;
  if (Array.isArray(value)) { for (const v of value) repair(v, depth + 1); return; }
  if (Object.getPrototypeOf(value) !== Object.prototype) return;
  for (const k in value) {
    const v = value[k];
    if (typeof v === 'string') { if (k === 'url' && v.includes('/attachments/')) value[k] = lasting(v); }
    else repair(v, depth + 1);
  }
}

function attach(client) {
  const request = client.rest.request.bind(client.rest);
  client.rest.request = options => {
    if (options.body && options.method !== 'GET') repair(options.body);
    return request(options);
  };
}

module.exports = { attach, repair, lasting };
