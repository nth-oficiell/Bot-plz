// Commandes slash : ne les renvoie à Discord que si elles ont vraiment changé.
// ApplicationCommand#equals de discord.js les croit toujours différentes (integration_types rempli par Discord,
// nsfw absent du code) : chaque démarrage renvoyait alors toutes les commandes de tous les bots.
const { Routes } = require('discord.js');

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

module.exports = { publish, same };
