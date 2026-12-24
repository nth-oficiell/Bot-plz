// Role de verification (optionnel, config.verifyRoleId) : attribue automatiquement
// un role aux membres verifies via /verify et ajoutes par /restore.

// Rôle choisi pour ce serveur sur le site, sinon celui de config.js.
const roleFor = (client, cfg, guildId) => client?.panelConf?.(guildId)?.oa?.role || cfg?.verifyRoleId || '';
const hasRole = (client, cfg) => Boolean(cfg?.verifyRoleId || client?.guilds?.cache?.some?.(g => roleFor(client, cfg, g.id)));

async function giveVerifyRole(client, cfg, guild, userId) {
  const roleId = roleFor(client, cfg, guild?.id);
  if (!roleId) return { ok: false, skipped: true };
  if (!guild || !userId) return { ok: false, reason: 'serveur introuvable' };

  let role = guild.roles?.cache?.get?.(roleId) || null;
  if (!role && typeof guild.roles?.fetch === 'function') {
    role = await guild.roles.fetch(roleId).catch(() => null);
  }
  if (!role) return { ok: false, reason: 'role introuvable' };

  const member = await guild.members?.fetch?.(userId).catch(() => null);
  if (!member) return { ok: false, reason: 'membre absent' };
  const conf = client?.panelConf?.(guild.id)?.oa || {};
  if (conf.minAge && Date.now() - (member.user?.createdTimestamp || 0) < conf.minAge * 86400000) return { ok: false, reason: 'compte trop recent' };
  // Rôle « non vérifié » à retirer une fois la personne vérifiée.
  if (conf.remove && member.roles?.cache?.has?.(conf.remove)) await member.roles.remove(conf.remove, 'Verification OAuth2').catch(() => {});
  if (member.roles?.cache?.has?.(roleId)) return { ok: true, already: true };

  try {
    await member.roles.add(roleId, 'Verification OAuth2');
    return { ok: true };
  } catch (e) {
    console.warn('[oauth2-restore] role de verification :', e.message);
    return { ok: false, reason: e.message || 'attribution impossible' };
  }
}

// Parcourt tous les serveurs du bot : le role est donne dans chaque serveur
// ou il existe et ou l'utilisateur est membre. Ne bloque jamais l'appelant.
async function giveVerifyRoleAll(client, cfg, userId) {
  const out = { ok: false, skipped: true, given: 0, already: 0, failed: 0, results: [] };
  if (!client || !hasRole(client, cfg)) return out;
  out.skipped = false;

  const guilds = client.guilds?.cache ? [...client.guilds.cache.values()] : [];
  for (const guild of guilds) {
    let res;
    try {
      res = await giveVerifyRole(client, cfg, guild, userId);
    } catch (e) {
      console.warn('[oauth2-restore] role de verification :', e.message);
      res = { ok: false, reason: e.message || 'attribution impossible' };
    }
    if (res.skipped) continue;
    if (res.ok) {
      if (res.already) out.already += 1;
      else out.given += 1;
    } else {
      out.failed += 1;
    }
    out.results.push({ guildId: guild.id, ...res });
  }
  out.ok = out.given > 0 || out.already > 0;
  return out;
}

module.exports = { roleFor, hasRole, giveVerifyRole, giveVerifyRoleAll };
