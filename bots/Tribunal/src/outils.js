// Ce que les quatre parties partagent : droits, textes, salons, envois.
const { MessageFlags, PermissionFlagsBits: P, TextDisplayBuilder } = require('discord.js');
const reglages = require('./reglages');
const acces = require('./acces');
const kit = require('./kit');
const run = require('./run');

const reg = gid => reglages.get(gid);
const a = (member, roles) => (roles || []).some(r => member?.roles?.cache?.has(r));
const rang = (client, guild, member) => acces.rank({ client, guild, member, user: { id: member?.id } });
const agent = i => rang(i.client, i.guild, i.member) >= 1;
const juge = (client, guild, member) => rang(client, guild, member) >= 2 || a(member, reg(guild.id).fic_juges);

// Un texte réglable, avec ses variables. Vide : le texte d'origine.
function texte(guild, key, membre) {
  const brut = String(reg(guild.id)[key] || reglages.FIELDS[key]?.def || '');
  return brut.replace(/\{serveur\}/gi, () => guild.name).replace(/\{membre\}/gi, () => membre || 'ce membre');
}

// ---------- Les permissions sur un membre ----------
// Les sanctions : [clé, nom, permission, durée en minutes]
const SANCTIONS = [
  ['to10', 'Exclusion de 10 minutes', 'ModerateMembers', 10], ['to60', 'Exclusion d’une heure', 'ModerateMembers', 60],
  ['to1440', 'Exclusion d’un jour', 'ModerateMembers', 1440], ['to10080', 'Exclusion d’une semaine', 'ModerateMembers', 10080],
  ['deco', 'Déconnecter du vocal', 'MoveMembers'], ['mute', 'Rendre muet en vocal', 'MuteMembers'],
  ['kick', 'Expulser', 'KickMembers'], ['ban', 'Bannir', 'BanMembers'],
];
const haut = m => m?.roles?.highest?.position ?? 0;
// Renvoie une phrase si `qui` ne peut pas faire ça à `cible` (membre, ou null s'il n'est plus là), sinon null.
// `admis` : son droit a déjà été vérifié (juge d'une demande), il ne reste que les rôles et les permissions du bot.
function interdit(client, guild, qui, cible, perm, admis = false) {
  const moi = guild.members.me;
  const parEquipe = reg(guild.id).equipe_sanctionne && a(qui, reg(guild.id).equipe);
  if (!admis && !qui?.permissions?.has(P[perm]) && !parEquipe) return 'Tu n’as pas la permission de faire ça.';
  if (!moi?.permissions?.has(P[perm])) return 'Il me manque la permission pour faire ça.';
  if (!cible) return null;
  if (cible.id === guild.ownerId) return 'Personne ne peut sanctionner le propriétaire du serveur.';
  if (cible.id === moi.id) return 'Je ne peux pas me sanctionner.';
  if (qui.id !== guild.ownerId && haut(cible) >= haut(qui)) return 'Son rôle est aussi haut que le tien, ou plus.';
  if (haut(cible) >= haut(moi)) return 'Son rôle est au-dessus du mien : monte mon rôle dans les réglages du serveur.';
  return null;
}

const membre = (guild, id) => guild.members.cache.get(id) || guild.members.fetch(id).catch(() => null);

// ---------- Les envois ----------
const salon = (guild, id) => (id ? guild.channels.cache.get(id) || null : null);
// Envoie dans un salon réglé, ou dit clairement pourquoi c'est impossible.
async function envoyer(guild, id, payload, quoi) {
  const ch = salon(guild, id);
  if (!ch) run.refus(`Le salon ${quoi} n’est pas réglé ou a été supprimé.`, 'Un gérant peut le choisir avec la commande config.');
  try { return await ch.send(payload); } catch (e) {
    console.error('[tribunal] envoi', e.message);
    return run.refus(`Je n’arrive pas à écrire dans <#${ch.id}>.`, 'Il me faut voir le salon, envoyer des messages et joindre des fichiers.');
  }
}
async function message(guild, chId, msgId) {
  const ch = salon(guild, chId);
  return ch && msgId ? ch.messages.fetch({ message: msgId, force: true }).catch(() => null) : null;
}
const lien = (guild, chId, msgId) => `https://discord.com/channels/${guild.id}/${chId}${msgId ? `/${msgId}` : ''}`;
// false si les messages privés sont fermés.
async function mp(client, userId, text, detail) {
  try { const u = await client.users.fetch(userId); await u.send(kit.note(text, detail)); return true; } catch { return false; }
}

// Marque les blocs qui montrent un texte écrit par quelqu'un : le manager n'y ajoute pas d'icône.
function brut(payload, ...textes) {
  const vus = textes.filter(Boolean), marque = c => {
    if (c instanceof TextDisplayBuilder) { if (vus.some(t => c.data.content?.includes(t))) globalThis.__glowBrut?.(c); } else c.components?.forEach(marque);
  };
  payload.components.forEach(marque);
  return payload;
}

// Une seule modification à la fois par message.
const files = new Map();
function file(key, fn) {
  const p = (files.get(key) || Promise.resolve()).then(fn);
  const fin = p.catch(() => {}).then(() => { if (files.get(key) === fin) files.delete(key); });
  files.set(key, fin);
  return p;
}

const heure = ms => new Date(ms).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const jour = (ms, an = false) => new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', ...(an ? { year: 'numeric' } : {}) });

// Répond à un bouton par un message que seule la personne voit.
const seul = (i, text, detail) => i.reply(kit.quiet(kit.note(text, detail)));
const SILENCE = MessageFlags.SuppressNotifications;

module.exports = { reg, a, rang, agent, juge, texte, SANCTIONS, interdit, membre, salon, envoyer, message, lien, mp, brut, file, heure, jour, seul, SILENCE };
