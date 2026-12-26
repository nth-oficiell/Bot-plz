// Les écrans : une image dans un container sans couleur, avec les onglets en boutons. Sans emoji.
const { ActionRowBuilder, AttachmentBuilder, ContainerBuilder, StringSelectMenuBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, TextDisplayBuilder } = require('discord.js');
const render = require('./render');

const V2 = MessageFlags.IsComponentsV2;
const td = s => new TextDisplayBuilder().setContent(s);
// Un sélecteur pour changer de page (la page affichée est cochée).
function tabs(id, list, current) {
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder('Choisir une section')
    .addOptions(list.map(([value, label, description]) => ({ label, value, description, default: value === current }))));
}
const USER_TABS = [['g', 'Général', 'Classements, messages, vocal, salons favoris, activité'], ['m', 'Messages', 'Jour par jour et salons écrits'], ['v', 'Vocal', 'Jour par jour et salons vocaux'], ['r', 'Classements', 'Top messages et top vocal']];
const GUILD_TABS = [['g', 'Général', 'Messages, vocal, membres actifs, activité'], ['r', 'Classements', 'Top messages et top vocal'], ['s', 'Salons', 'Salons écrits et vocaux les plus actifs']];

function framed(buffer, row) {
  const file = new AttachmentBuilder(buffer, { name: 'stats.png' });
  const c = new ContainerBuilder()
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://stats.png')))
    .addActionRowComponents(row);
  return { components: [c], files: [file], attachments: [], flags: V2, allowedMentions: { parse: [] } };
}
// Le sélecteur porte l'ID de la personne qui a lancé la commande : elle seule peut s'en servir.
async function user(member, page = 'g', by = member.id) {
  if (!USER_TABS.some(([id]) => id === page)) page = 'g';
  return framed(await render.user(member, page), tabs(`st:u:${member.id}:${by}`, USER_TABS, page));
}
async function guild(g, page = 'g', by = '') {
  if (!GUILD_TABS.some(([id]) => id === page)) page = 'g';
  return framed(await render.guild(g, page), tabs(`st:t:${by}`, GUILD_TABS, page));
}

function help(prefix) {
  const c = new ContainerBuilder().addTextDisplayComponents(td([
    '## Commandes disponibles',
    `**${prefix}u** \`[membre]\`\nStatistiques d’un membre : messages, temps vocal, classement et salons principaux.`,
    `**${prefix}t**\nStatistiques du serveur : activité, membres actifs et classements.`,
    `**${prefix}help**\nAffiche cette liste.`,
    '-# Également disponibles en commandes slash : /stats, /serveur et /help.',
  ].join('\n')));
  return { components: [c], flags: V2 };
}

const note = text => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(text))], flags: V2 | MessageFlags.Ephemeral });

module.exports = { user, guild, help, note, V2 };
