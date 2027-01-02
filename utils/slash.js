// Commandes slash : ne les renvoie à Discord que si elles ont vraiment changé.
// ApplicationCommand#equals de discord.js les croit toujours différentes (integration_types rempli par Discord,
// nsfw absent du code) : chaque démarrage renvoyait alors toutes les commandes de tous les bots.
const { Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
const STATE = path.join(__dirname, '..', 'data', 'slash-scope.json');

const words = o => JSON.stringify(Object.entries(o || {}).filter(([, v]) => v != null).sort());
const option = o => [
  o.type, o.name, o.description, !!o.required, !!o.autocomplete, o.min_value ?? null, o.max_value ?? null, o.min_length ?? null, o.max_length ?? null,
  words(o.name_localizations), words(o.description_localizations), [...(o.channel_types || [])].sort((a, b) => a - b),
  (o.choices || []).map(c => [c.name, c.value, words(c.name_localizations)]), (o.options || []).map(option),
];
const command = c => JSON.stringify([
  c.type ?? 1, c.name, c.description || '', !!c.nsfw, c.default_member_permissions == null ? null : String(c.default_member_permissions),
  words(c.name_localizations), words(c.description_localizations), (c.options || []).map(option),
]);
const list = a => a && JSON.stringify([...a].sort((x, y) => x - y));

function same(online, wanted) {
  if (!Array.isArray(online) || online.length !== wanted.length) return false;
  const known = new Map(online.map(c => [`${c.type ?? 1}:${c.name}`, c]));
  return wanted.every(c => {
    const cur = known.get(`${c.type ?? 1}:${c.name}`);
    if (!cur || command(cur) !== command(c)) return false;
    // Où la commande marche : comparé seulement si le code le dit, sinon Discord met ses valeurs à lui.
    if (c.contexts ? list(c.contexts) !== list(cur.contexts) : (c.dm_permission ?? true) !== (cur.dm_permission ?? true)) return false;
    return !c.integration_types || list(c.integration_types) === list(cur.integration_types);
  });
}

// Renvoie true si les commandes ont été envoyées, false si elles étaient déjà à jour. `current` : dit si le bot est toujours le bon.
async function publish(client, commands, { guildId = null, current = () => true } = {}) {
  const body = [...commands.values()].map(c => c.data.toJSON());
  const app = client.application.id;
  const route = guildId ? Routes.applicationGuildCommands(app, guildId) : Routes.applicationCommands(app);
  const online = await client.rest.get(route, { query: new URLSearchParams({ with_localizations: 'true' }) });
  // Le passage par JSON enlève les champs « undefined », comme à l'envoi.
  if (!current() || same(online, JSON.parse(JSON.stringify(body)))) return false;
  await client.application.commands.set(body, guildId || undefined);
  return true;
}

// Discord affiche deux fois les mêmes commandes si une copie reste dans une autre portée (globales ou d'un serveur).
async function clearScope(client, app, scope) {
  try {
    const route = scope ? Routes.applicationGuildCommands(app, scope) : Routes.applicationCommands(app);
    const online = await client.rest.get(route, { query: new URLSearchParams({ with_localizations: 'true' }) });
    if (Array.isArray(online) && online.length) await client.application.commands.set([], scope || undefined);
  } catch (e) { console.error('[commandes] portée à nettoyer :', e.message); }
}

// `scopes` : les serveurs où le manager publie (null = global). Enlève ses commandes des autres portées.
async function cleanOther(client, scopes) {
  const app = client.application.id;
  const keep = new Set(scopes.map(s => s || 'global'));
  const keyOf = id => id || 'global';
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
  if (prev && Array.isArray(prev.scopes)) {
    for (const id of prev.scopes) {
      const key = keyOf(id);
      if (!keep.has(key)) await clearScope(client, app, key === 'global' ? null : key);
    }
  } else {
    // Première fois : on nettoie les copies restées ailleurs (c'est ce qui doublait les commandes).
    if (keep.has('global')) {
      for (const id of client.guilds.cache.keys()) await clearScope(client, app, id);
    } else {
      await clearScope(client, app, null);
      for (const id of client.guilds.cache.keys()) if (!keep.has(id)) await clearScope(client, app, id);
    }
  }
  try {
    fs.mkdirSync(path.dirname(STATE), { recursive: true });
    fs.writeFileSync(STATE, JSON.stringify({ scopes: [...keep] }));
  } catch (e) { console.error('[commandes] portée enregistrée :', e.message); }
}

module.exports = { publish, same, cleanOther };
