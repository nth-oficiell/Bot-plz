// Réglages du serveur faits depuis le site : salon de logs, message privé, sanctions automatiques.
const { getDb, saveDb } = require('./db.js');
const { card, error } = require('./ui.js');

const confOf = i => i.client.panelConf?.(i.guildId)?.sa || {};
const uid = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Message privé à la personne sanctionnée. Pour une expulsion, à envoyer avant qu'elle parte.
async function dm(i, target, { type, reason, duration }) {
  if (!confOf(i).dm || target.bot) return;
  await target.send(card({
    title: `${type} sur ${i.guild.name}`,
    body: [`**Raison :** ${reason}${duration ? `\n**Durée :** ${duration}` : ''}`, confOf(i).dmText || null],
  })).catch(() => {});
}

async function log(i, target, { type, reason, duration, auto }) {
  const ch = i.guild.channels.cache.get(confOf(i).log);
  if (!ch) return;
  await ch.send({
    ...card({
      title: type,
      body: [
        `**Utilisateur :** <@${target.id}> (\`${target.id}\`)\n**Raison :** ${reason}${duration ? `\n**Durée :** ${duration}` : ''}`,
        `**Modérateur :** ${auto ? 'sanction automatique' : `<@${i.user.id}>`}`,
      ],
    }),
    allowedMentions: { parse: [] },
  }).catch(e => console.error('[sanction] logs :', e.message));
}

// Sanction prévue quand ce nombre d'avertissements est atteint sur ce serveur.
async function autoSanction(i, target) {
  const all = getDb().avertissements?.[target.id] || [];
  const days = confOf(i).expire;
  const count = all.filter(a => (!a.guildId || a.guildId === i.guildId) && !(days && a.at && Date.now() - a.at > days * 86400000)).length;
  const rule = (confOf(i).rules || []).find(r => r.count === count);
  if (!rule) return;
  const reason = `${count} avertissements`;
  const member = await i.guild.members.fetch(target.id).catch(() => null);
  if (!member) return;
  const info = { reason, auto: true };
  try {
    if (rule.action === 'mute') {
      const roleId = getDb().muteRole;
      if (!roleId || !i.guild.roles.cache.has(roleId)) throw new Error('aucun rôle mute choisi');
      await member.roles.add(roleId);
      const db = getDb();
      (db.mutes ??= {})[target.id] = {
        userId: target.id, username: target.username, reason, moderator: i.client.user.id,
        duration: `${rule.minutes} min`, expiresAt: Date.now() + rule.minutes * 60000, date: new Date().toLocaleDateString('fr-FR'),
      };
      saveDb(db);
      Object.assign(info, { type: 'TempMute', duration: `${rule.minutes} min` });
      await dm(i, target, info);
    } else {
      if (rule.action === 'kick' ? !member.kickable : !member.bannable) throw new Error('le rôle du membre est trop haut pour le bot');
      info.type = rule.action === 'kick' ? 'Kick' : 'Ban';
      await dm(i, target, info);
      if (rule.action === 'kick') await member.kick(reason);
      else await member.ban({ reason });
    }
  } catch (e) {
    await i.followUp?.(card({ title: 'Sanction automatique impossible', body: String(e.message).slice(0, 200) })).catch(() => {});
    return;
  }
  const db = getDb();
  ((db.sanctions ??= {})[target.id] ??= []).push({ id: uid(), type: info.type, reason, moderator: i.client.user.id, date: new Date().toLocaleDateString('fr-FR'), ...(info.duration ? { duration: info.duration } : {}) });
  saveDb(db);
  await log(i, target, info);
}

// À appeler après chaque sanction. sent : le message privé est déjà parti.
async function after(i, target, info, { sent = false } = {}) {
  try {
    if (!sent && !info.quiet) await dm(i, target, info);
    await log(i, target, info);
    if (info.type === 'Avertissement') await autoSanction(i, target);
  } catch (e) {
    console.error('[sanction] réglages du serveur :', e.message);
  }
}

// Sanction refusée par les réglages du serveur : répond et renvoie true.
async function refuse(i, target) {
  const conf = confOf(i);
  let why = null;
  if (conf.reason && !i.options.getString('raison')?.trim()) why = 'Écris une raison, elle est obligatoire sur ce serveur.';
  else if (conf.safe?.length) {
    const member = await i.guild.members.fetch(target.id).catch(() => null);
    if (member && conf.safe.some(id => member.roles.cache.has(id))) why = 'Ce membre a un rôle protégé.';
  }
  if (!why) return false;
  await i.reply(error(why, { ephemeral: true }));
  return true;
}

module.exports = { after, dm, log, refuse };
