const { StringSelectMenuBuilder, ActionRowBuilder } = require('discord.js');
const { td, V2, ContainerBuilder } = require('./ui');

// Aucune couleur sur les containers
const CATEGORIES = {
  user: ['utilisateur', '🎯', '(user.mention) nous a rejoint, compte créé (user.createdAt)', [
    ['(user.mention)', 'Mentionne le membre concerné'],
    ['(user.name)', 'Le nom du membre concerné'],
    ['(user.displayname)', 'Le pseudo du membre sur le serveur'],
    ['(user.id)', "L'ID du membre concerné"],
    ['(user.createdAt)', 'La date de création du compte du membre concerné'],
    ['(user.createdDate)', 'La date et l\'heure de création du compte du membre concerné'],
    ['(user.joinAt)', "La date d'arrivée du membre concerné"],
    ['(user.pic)', "L'avatar du membre concerné"],
    ['(user.banner)', 'La bannière du membre concerné si existante'],
    ['(random.NUMBER)', 'Renvoie un nombre aléatoire entre 1 et un nombre spécifié'],
  ]],
  guild: ['serveur', '📜', '(guild.name) compte (guild.members) membres', [
    ['(guild.name)', 'Le nom du serveur'],
    ['(guild.id)', "L'ID du serveur"],
    ['(guild.icon)', "L'icône du serveur (messages uniquement)"],
    ['(guild.members)', "Le nombre total d'utilisateurs présents dans le serveur"],
    ['(guild.members-ROLEID)', "Le nombre de membres ayant un rôle précis. Remplace ROLEID par l'ID du rôle"],
    ['(guild.bots)', 'Le nombre total de robots présents dans le serveur'],
    ['(guild.human)', "Le nombre total d'humains (non-bots)"],
    ['(guild.online)', 'Le nombre de membres en ligne'],
    ['(guild.offline)', 'Le nombre de membres hors ligne'],
    ['(guild.createdAt)', 'La date de création du serveur'],
    ['(guild.createdDate)', "La date et l'heure de création du serveur"],
    ['(guild.boost)', 'Le nombre de boosts du serveur'],
    ['(guild.channels)', 'Le nombre total de salons'],
    ['(guild.roles)', 'Le nombre total de rôles'],
  ]],
  voice: ['vocal', '🔊', 'Il y a (guild.voice) membres en vocal sur (guild.name) !', [
    ['(guild.voice)', 'Le nombre de membres en vocal'],
    ['(guild.stream)', "Le nombre de membres en partage d'écran"],
    ['(guild.deaf)', 'Le nombre de membres en sourdine'],
    ['(guild.mute)', 'Le nombre de membres en muet'],
    ['(guild.cam)', 'Le nombre de membres avec la caméra allumée'],
    ['(guild.unmute)', 'Le nombre de membres en vocal avec le micro ouvert'],
  ]],
  channel: ['salon', '🏷️', 'Bienvenue dans (channel.mention)', [
    ['(channel.mention)', 'Mentionne le salon du message'],
    ['(channel.name)', 'Le nom du salon'],
    ['(channel.id)', "L'ID du salon"],
  ]],
  bot: ['bot', '🤖', 'Je suis sur (bot.guilds) serveurs !', [
    ['(bot.users)', "Nombre total d'utilisateurs connus par le bot"],
    ['(bot.guilds)', 'Nombre total de serveurs du bot'],
    ['(bot.channels)', 'Nombre total de salons connus par le bot'],
    ['(bot.roles)', 'Nombre total de rôles connus par le bot'],
    ['(bot.emojis)', 'Nombre total d\'émojis connus par le bot'],
  ]],
};

function render(key = 'user', extraFlags = 0) {
  const [label, , example, vars] = CATEGORIES[key] || CATEGORIES.user;
  const c = new ContainerBuilder().setAccentColor(0x6366F1).addTextDisplayComponents(
    td(`### Variables de type ${label}\nExemple simple : \`${example}\``),
    td(vars.map(([name, desc]) => `**${name}**\n${desc}`).join('\n')),
    td('**⚠️ Les variables fonctionnent uniquement dans les commandes les autorisant (joinsettings, compteur). Les compteurs n\'acceptent pas les variables utilisateur et salon.**'),
  );
  const menu = new StringSelectMenuBuilder().setCustomId('var_cat').setPlaceholder('Sélectionne une catégorie')
    .addOptions(Object.entries(CATEGORIES).map(([value, [name, emoji]]) =>
      ({ label: `Affiche les variables de type ${name}`, value, emoji })));
  return { components: [c, new ActionRowBuilder().addComponents(menu)], flags: V2 | extraFlags, allowedMentions: { parse: [] } };
}

const onInteraction = (i) => i.update(render(i.values[0]));

module.exports = { render, onInteraction, CATEGORIES };
