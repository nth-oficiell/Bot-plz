const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');

const KEY = 'voice';

// Réglages vocaux : salons protégés du joinvoc, blacklist vocale, rôles donnés en vocal
function state(guildId) {
  const s = store.get(guildId, KEY, {});
  s.antijoinvoc = Array.isArray(s.antijoinvoc) ? s.antijoinvoc : [];
  s.blvoc = Array.isArray(s.blvoc) ? s.blvoc : [];
  s.voiceroles = Array.isArray(s.voiceroles) ? s.voiceroles : [];
  return s;
}
const save = () => store.save();

const isOwnerLike = (guild, userId) => userId === guild.ownerId || owners.isOwner(userId) || buyers.isBuyer(userId);

function isBlacklisted(member) {
  const s = store.peek(member.guild.id, KEY);
  if (!s?.blvoc?.length || isOwnerLike(member.guild, member.id)) return false;
  return s.blvoc.includes(member.id) || s.blvoc.some((id) => member.roles.cache.has(id));
}

async function onVoiceState(oldState, newState) {
  const member = newState.member || oldState.member;
  if (!member || member.user.bot) return;
  const guild = member.guild;
  const s = store.peek(guild.id, KEY);
  if (!s) return;

  const joined = newState.channelId && newState.channelId !== oldState.channelId;
  if (joined && isBlacklisted(member)) {
    await member.voice.disconnect('Blacklist vocale').catch(() => {});
    return;
  }
  if (s.voiceroles?.length) {
    const roles = s.voiceroles.filter((id) => guild.roles.cache.get(id)?.editable);
    if (!oldState.channelId && newState.channelId && roles.length) {
      await member.roles.add(roles, 'Voiceroles : arrivée en vocal').catch(() => {});
    } else if (oldState.channelId && !newState.channelId && roles.length) {
      await member.roles.remove(roles, 'Voiceroles : départ du vocal').catch(() => {});
    }
  }
}

module.exports = { state, save, isOwnerLike, isBlacklisted, onVoiceState };
