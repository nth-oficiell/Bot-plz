async function findUser(client, message, args) {
  const q = args[0];
  if (!q) return null;
  const low = q.toLowerCase();
  return message.mentions.users.first() ||
    client.users.cache.get(q) ||
    client.users.cache.find(u => u.displayName.toLowerCase().includes(low)) ||
    client.users.cache.find(u => u.username.toLowerCase().includes(low)) ||
    await client.users.fetch(q).catch(() => null);
}
module.exports = { findUser };
