// La personne visée est TOUJOURS le premier mot de la commande. Une mention dans la raison, ou le message auquel
// on répond, ne doit jamais désigner quelqu’un d’autre ; un bout de pseudo non plus (la sanction touche tous les serveurs).
async function findUser(client, message, args) {
  const q = args[0];
  if (!q) return null;
  const id = /^(?:<@!?)?(\d{17,20})>?$/.exec(q)?.[1];
  if (id) return client.users.cache.get(id) || client.users.fetch(id).catch(() => null);
  const low = q.replace(/^@/, '').toLowerCase();
  const named = field => [...client.users.cache.filter(u => String(u[field] || '').toLowerCase() === low).values()];
  const by = named('username');
  const found = by.length ? by : named('displayName');
  return found.length === 1 ? found[0] : null; // deux personnes du même nom : il faut mentionner
}
module.exports = { findUser };
