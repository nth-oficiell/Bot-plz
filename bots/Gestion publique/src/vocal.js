// +vocal : un menu pour choisir le rôle, puis les membres de ce rôle qui ne sont pas en vocal, et un bouton pour les mentionner.
// +vocal @rôle va directement à la liste.
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, RoleSelectMenuBuilder } = require('discord.js');
const { card, V2 } = require('./ui');

const secret = t => ({ components: [card(0xED4245, [t])], flags: V2 | MessageFlags.Ephemeral });

async function absents(guild, role) {
  // Toute la liste des membres, pour ne rater personne (le cache peut être incomplet).
  await guild.members.fetch().catch(() => {});
  return [...role.members.values()].filter(m => !m.user.bot && !m.voice?.channelId);
}

// Le menu déroulant avec tous les rôles du serveur.
const picker = () => new ActionRowBuilder().addComponents(new RoleSelectMenuBuilder().setCustomId('vo_pick').setPlaceholder('Choisis le rôle à réveiller').setMinValues(1).setMaxValues(1));
const menu = () => card(0x5865F2, ['## Réveiller un rôle', 'Choisis un rôle : je te montre qui n’est pas en vocal, puis tu peux les mentionner.'], [picker()]);

function view(role, list, done) {
  const shown = list.slice(0, 60).map(m => `<@${m.id}>`).join(' ');
  const more = list.length > 60 ? `\n-# Et ${list.length - 60} de plus.` : '';
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`vo_ping:${role.id}`).setLabel(done ? 'Mentionner à nouveau' : 'Mentionner les absents').setStyle(ButtonStyle.Primary).setDisabled(!list.length));
  return card(0x5865F2, [
    `## Pas en vocal`,
    `Rôle : <@&${role.id}>`,
    list.length ? `**${list.length}** membre${list.length > 1 ? 's' : ''} pas en vocal :\n${shown}${more}` : 'Tout le monde avec ce rôle est en vocal.',
    done ? `-# ${done}` : null,
  ], [row, picker()]);
}

async function command(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return i.reply(secret('Il faut la permission « Gérer les messages ».'));
  const role = i.options.getRole('role');
  if (!role || role.id === i.guildId) return i.reply({ components: [menu()], flags: V2 });
  const list = await absents(i.guild, i.guild.roles.cache.get(role.id) || role);
  return i.reply({ components: [view(role, list)], flags: V2, allowedMentions: { parse: [] } });
}

async function onInteraction(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return i.reply(secret('Il faut la permission « Gérer les messages ».'));
  if (i.customId === 'vo_pick') {
    const role = i.guild.roles.cache.get(i.values?.[0]);
    if (!role || role.id === i.guildId) return i.reply(secret('Choisis un autre rôle.'));
    await i.deferUpdate().catch(() => {});
    const list = await absents(i.guild, role);
    return i.editReply({ components: [view(role, list)], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
  }
  const role = i.guild.roles.cache.get(i.customId.split(':')[1]);
  if (!role) return i.reply(secret('Ce rôle n’existe plus.'));
  await i.deferUpdate().catch(() => {});
  const list = await absents(i.guild, role);
  // Des messages de 90 mentions au plus, sans dépasser la taille d'un message.
  let batch = [];
  const send = async () => { if (!batch.length) return; await i.channel.send({ components: [card(null, ['## Venez en vocal', batch.map(id => `<@${id}>`).join(' ')])], flags: V2, allowedMentions: { users: batch } }).catch(() => {}); batch = []; };
  for (const m of list) { batch.push(m.id); if (batch.length >= 90) await send(); }
  await send();
  return i.editReply({ components: [view(role, list, list.length ? `${list.length} membre${list.length > 1 ? 's' : ''} mentionné${list.length > 1 ? 's' : ''} par ${i.user.username}.` : null)], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
}

module.exports = { command, onInteraction };
