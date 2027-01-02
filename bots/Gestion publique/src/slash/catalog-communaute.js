// Communauté et staff : réponses automatiques, comptage, bump, réactions, notes, sanctions en cours, mode raid doux.
const { ChannelType } = require('discord.js');
const { P } = require('../slash-core');
const cm = () => require('../communaute');
const st = () => require('../staff');

const defs = {};
const member = (desc = 'Le membre') => b => b.addUserOption(o => o.setName('membre').setDescription(desc).setRequired(true));

defs.autoreact = { name: 'autoreact', description: 'Réactions automatiques avec des emojis sur les messages d’un salon', category: 'utilitaires', perms: P.ManageGuild, execute: i => require('../autoreact').autoreact(i) };
defs.autoreply = { name: 'autoreply', description: 'Réponses automatiques quand un mot est écrit', category: 'utilitaires', perms: P.ManageGuild, execute: i => cm().autoreply(i) };
defs.ia = { name: 'ia', description: 'Le bot répond avec l’IA quand on le mentionne : prompt, allumer, couper', category: 'utilitaires', perms: P.ManageGuild,
  options: b => b.addStringOption(o => o.setName('etat').setDescription('Allumer ou couper').addChoices({ name: 'on', value: 'on' }, { name: 'off', value: 'off' })), execute: i => require('../iaping').commande(i) };
defs.comptage = { name: 'comptage', description: 'Salon de comptage (1, 2, 3…)', category: 'utilitaires', perms: P.ManageGuild,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Le salon où compter').addChannelTypes(ChannelType.GuildText)), execute: i => cm().comptage(i) };
defs.bump = { name: 'bump', description: 'Rappel de bump Disboard toutes les 2 heures', category: 'utilitaires', perms: P.ManageGuild, execute: i => cm().bump(i) };
defs.hug = { name: 'hug', description: 'Faire un câlin à un membre', category: 'fun', options: member('Le membre à câliner'), execute: i => cm().hug(i) };
defs.pat = { name: 'pat', description: 'Caresser la tête d’un membre', category: 'fun', options: member('Le membre'), execute: i => cm().pat(i) };
defs.slap = { name: 'slap', description: 'Mettre une claque à un membre', category: 'fun', options: member('Le membre'), execute: i => cm().slap(i) };

defs.addnote = { name: 'addnote', description: 'Laisser une note du staff sur un membre', category: 'moderation', perms: P.ModerateMembers,
  options: b => member()(b).addStringOption(o => o.setName('texte').setDescription('La note').setRequired(true).setMaxLength(500)), execute: i => st().addNote(i) };
defs.notes = { name: 'notes', description: 'Voir les notes du staff sur un membre', category: 'moderation', perms: P.ModerateMembers, options: member(), execute: i => st().showNotes(i) };
defs.sanctions = { name: 'sanctions', description: 'Voir et lever les sanctions en cours', category: 'moderation', perms: P.ModerateMembers, execute: i => st().sanctions(i) };
defs.raidmode = { name: 'raidmode', description: 'Mode raid doux : ralentit le serveur pendant une vague d’arrivées', category: 'protection', perms: P.ManageGuild, execute: i => st().raidmode(i) };

// Quota vocal du staff.
const qt = () => require('../quota');
defs.quota = { name: 'quota', description: 'Régler le quota vocal du staff', category: 'moderation', perms: P.ManageGuild, execute: i => qt().command(i) };
defs.progression = { name: 'progression', description: 'Ta progression vocale (quota du staff)', category: 'vocal',
  options: b => b.addUserOption(o => o.setName('membre').setDescription('Un autre membre (staff seulement)')), execute: i => qt().progression(i) };
defs.joker = { name: 'joker', description: 'Donner ou retirer des jokers de quota', category: 'moderation', perms: P.ManageGuild,
  options: b => member()(b).addIntegerOption(o => o.setName('nombre').setDescription('Nombre (négatif pour retirer)').setMinValue(-99).setMaxValue(99)), execute: i => qt().joker(i) };
defs.heures = { name: 'heures', description: 'Envoyer l’annonce de début ou de fin des heures journalières', category: 'moderation', perms: P.ManageGuild,
  options: b => b.addStringOption(o => o.setName('moment').setDescription('Début ou fin').addChoices({ name: 'début', value: 'debut' }, { name: 'fin', value: 'fin' })), execute: i => qt().heures(i) };

defs.autoclear = { name: 'autoclear', description: 'Vider un salon tout seul : chaque message part après un délai', category: 'utilitaires', perms: P.ManageGuild,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Le salon').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption(o => o.setName('delai').setDescription('30m, 2h, 1j, ou off pour arrêter').setMaxLength(10)), execute: i => require('../autoclear').command(i) };

module.exports = defs;
