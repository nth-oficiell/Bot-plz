const db = require('./db');
const { applyPunishment } = require('./punish');

const MAX = 60;
const UNDO = { mute: 'Mute', ban: 'Ban', derank: 'Derank' }; // un kick ne s'annule pas : la personne revient avec une invitation

const list = (gid) => (db.guild(gid).history ||= []);
const find = (gid, id) => list(gid).find((e) => e.id === id) || null;
const canUndo = (entry) => !!entry && !!UNDO[entry.type] && !entry.undoneBy;

// Applique la sanction et la garde dans l'historique. `id` est null si la sanction a échoué.
async function punish(member, p, reason, info) {
  const before = p.type === 'derank' ? member.roles.cache.filter((r) => r.id !== member.guild.id && !r.managed && r.editable).map((r) => r.id) : undefined;
  const result = await applyPunishment(member, p, reason);
  if (!result || result.startsWith('Échec')) return { result, id: null };
  const entry = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: Date.now(), uid: member.id, type: p.type, result, ...info, ...(before ? { roles: before } : {}) };
  const h = list(member.guild.id);
  h.push(entry);
  if (h.length > MAX) h.splice(0, h.length - MAX);
  db.save();
  return { result, id: entry.id };
}

// Annule une sanction. Renvoie null si c'est fait, sinon la raison du refus.
async function undo(guild, id, byId) {
  const entry = find(guild.id, id);
  if (!entry) return 'Cette sanction est trop ancienne, elle n’est plus dans l’historique.';
  if (entry.undoneBy) return `Déjà annulée par <@${entry.undoneBy}>.`;
  if (!UNDO[entry.type]) return 'Un kick ne s’annule pas : la personne peut revenir avec une invitation.';
  try {
    if (entry.type === 'ban') await guild.bans.remove(entry.uid, 'Shield · sanction annulée');
    else {
      const member = await guild.members.fetch(entry.uid).catch(() => null);
      if (!member) return 'Ce membre n’est plus sur le serveur.';
      if (entry.type === 'mute') await member.timeout(null, 'Shield · sanction annulée');
      else {
        const roles = (entry.roles || []).filter((r) => guild.roles.cache.get(r)?.editable && !member.roles.cache.has(r));
        if (roles.length) await member.roles.add(roles, 'Shield · sanction annulée');
      }
    }
  } catch (e) {
    if (e?.code === 10026) return 'Cette personne n’est plus bannie.';
    return `Je n’ai pas pu annuler (${e.message}).`;
  }
  entry.undoneBy = byId; entry.undoneAt = Date.now();
  db.save();
  return null;
}

module.exports = { list, find, canUndo, punish, undo };
