// Bannissement automatique d'une personne blacklistée, selon les réglages du serveur (site).
const { card } = require('./utils/v2');

async function guard(client, member, where) {
  const entry = client.db?.[member.id];
  if (!entry) return false;
  const conf = client.panelConf?.(member.guild.id)?.bl || {};
  if (conf[where] === false) return false;
  let result = 'Banni';
  try { await member.ban({ reason: entry.reason }); } catch (e) {
    result = `Bannissement impossible (${e.message})`;
    console.error('[blacklist] ban impossible :', e.message);
  }
  const ch = member.guild.channels.cache.get(conf.log);
  if (ch) {
    await ch.send(card({
      title: 'Personne blacklistée',
      body: [`**Membre :** <@${member.id}> (\`${member.id}\`)\n**Raison :** ${String(entry.reason).slice(0, 500)}`, `**Quand :** ${where === 'join' ? 'à son arrivée' : 'en écrivant un message'}\n**Résultat :** ${result}`],
    })).catch(() => {});
  }
  return true;
}

module.exports = { guard };
