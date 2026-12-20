// Role de verification (optionnel, config.verifyRoleId) : attribue automatiquement
// un role aux membres verifies via /verify et ajoutes par /restore.

async function giveVerifyRole(client, cfg, guild, userId) {
  const roleId = cfg?.verifyRoleId;
  if (!roleId) return { ok: false, skipped: true };
  if (!guild || !userId) return { ok: false, reason: 'serveur introuvable' };

  let role = guild.roles?.cache?.get?.(roleId) || null;
  if (!role && typeof guild.roles?.fetch === 'function') {
    role = await guild.roles.fetch(roleId).catch(() => null);
  }
  if (!role) return { ok: false, reason: 'role introuvable' };

  const member = await guild.members?.fetch?.(userId).catch(() => null);
  if (!member) return { ok: false, reason: 'membre absent' };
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
  if (!cfg?.verifyRoleId || !client) return out;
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

module.exports = { giveVerifyRole, giveVerifyRoleAll };
