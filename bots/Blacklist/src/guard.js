// Bannissement automatique d'une personne blacklistée, selon les réglages du serveur (site).
const { card } = require('./utils/v2');

async function guard(client, member, where) {
  const entry = client.db?.[member.id];
  if (!entry || (entry.until && entry.until <= Date.now())) return false;
  const conf = client.panelConf?.(member.guild.id)?.bl || {};
  if (conf[where] === false) return false;
  if ((conf.exempt || []).includes(member.id)) return false;
  const kick = conf.action === 'kick';
  if (conf.dm) await member.send(card({ title: `${kick ? 'Expulsion' : 'Bannissement'} de ${member.guild.name}`, body: conf.dmText || `**Raison :** ${String(entry.reason).slice(0, 500)}` })).catch(() => {});
  let result = kick ? 'Expulsé' : 'Banni';
  const reason = String(entry.reason).slice(0, 500); // les anciennes entrées peuvent être trop longues pour Discord
  try {
    if (kick) await member.kick(reason);
    else await member.ban({ reason, ...(conf.days ? { deleteMessageSeconds: Math.min(7, conf.days) * 86400 } : {}) });
  } catch (e) {
    result = `Sanction impossible (${e.message})`;
    console.error('[blacklist] sanction impossible :', e.message);
  }
  const ch = member.guild.channels.cache.get(conf.log);
  if (ch) {
    await ch.send(card({
      title: 'Personne blacklistée',
      body: [`**Membre :** <@${member.id}> (\`${member.id}\`)\n**Raison :** ${String(entry.reason).slice(0, 500)}`, `**Quand :** ${{ join: 'à son arrivée', message: 'en écrivant un message', scan: 'vérification des membres' }[where]}\n**Résultat :** ${result}`],
    })).catch(() => {});
  }
  return true;
}

// Passe en revue les membres déjà présents. Renvoie le nombre de personnes trouvées.
async function scan(client, guild) {
  const members = await guild.members.fetch();
  let found = 0;
  for (const m of members.values()) if (client.db?.[m.id] && await guard(client, m, 'scan')) found++;
  return found;
}

module.exports = { guard, scan };
