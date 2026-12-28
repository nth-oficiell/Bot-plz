// /diagnostic (et <préfixe>diagnostic) sur tous les bots : ce qui empêche le bot de travailler sur ce serveur.
// Les réglages lus sont ceux du site (utils/botsettings.js) : un réglage ajouté là-bas est vérifié ici sans rien changer.
// Gestion et Gestion publique ont le leur (src/diagnostic.js), plus complet.
const path = require('path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SlashCommandBuilder, MessageFlags, PermissionFlagsBits: P, SeparatorBuilder, TextDisplayBuilder } = require('discord.js');
const botowners = require('./botowners');

const LABELS = {
  Administrator: ['Administrateur', 'recopier et recréer tout le serveur'],
  ManageRoles: ['Gérer les rôles', 'donner ou retirer un rôle'],
  ManageChannels: ['Gérer les salons', 'créer, renommer et verrouiller des salons'],
  ManageMessages: ['Gérer les messages', 'supprimer des messages'],
  BanMembers: ['Bannir des membres', 'bannir et débannir'],
  KickMembers: ['Expulser des membres', 'expulser'],
  ModerateMembers: ['Exclure temporairement des membres', 'mute'],
  ManageGuild: ['Gérer le serveur', 'suivre les invitations'],
  ManageWebhooks: ['Gérer les webhooks', 'arrêter les webhooks indésirables'],
  ViewAuditLog: ['Voir les logs du serveur', 'savoir qui a fait quoi'],
  MoveMembers: ['Déplacer des membres', 'déplacer et déconnecter en vocal'],
  MuteMembers: ['Rendre les membres muets', 'mute en vocal'],
  ManageNicknames: ['Gérer les pseudos', 'changer un pseudo'],
  Connect: ['Se connecter', 'entrer dans un salon vocal'],
  Speak: ['Parler', 'jouer la musique'],
  AttachFiles: ['Joindre des fichiers', 'envoyer des images'],
  AddReactions: ['Ajouter des réactions', 'réagir aux messages'],
  CreateInstantInvite: ['Créer une invitation', 'rajouter les membres sauvegardés'],
};
// Ce dont chaque bot a besoin pour marcher en entier.
const MUSIC = ['Connect', 'Speak'];
const NEEDS = {
  Blacklist: ['BanMembers', 'ViewAuditLog'],
  Coin: ['AttachFiles'],
  'Gestion V4': ['ManageRoles', 'ManageChannels', 'ManageMessages', 'BanMembers', 'KickMembers', 'ModerateMembers', 'ManageGuild', 'ViewAuditLog', 'MoveMembers', 'MuteMembers', 'ManageNicknames', 'ManageWebhooks', 'AttachFiles'],
  'Ghost backup JS': ['Administrator'],
  Giveaway: ['AddReactions'],
  Musique: MUSIC,
  'Musique V2': MUSIC,
  'OAuth2 Restore': ['CreateInstantInvite'],
  Sanction: ['ManageRoles', 'ManageMessages', 'BanMembers', 'KickMembers', 'ManageGuild'],
  Shield: ['BanMembers', 'KickMembers', 'ModerateMembers', 'ManageRoles', 'ManageMessages', 'ManageChannels', 'ViewAuditLog', 'ManageWebhooks'],
  Stats: ['AttachFiles'],
  'Voice Master': ['ManageChannels', 'ManageRoles', 'MoveMembers', 'MuteMembers', 'Connect'],
};
const OWN = new Set(['Gestion', 'Gestion publique']); // ont déjà leur +diagnostic
const ID = /^\d{17,20}$/;
const few = list => (list.length > 3 ? `${list.slice(0, 3).join(', ')} et ${list.length - 3} de plus` : list.join(', '));
const s = n => (n > 1 ? 's' : '');

// Les salons et rôles choisis dans une section de réglages, listes comprises.
// `give` ou `given` sur un champ : le bot donne ce rôle, il doit donc être sous le sien.
function picked(fields, out = { send: [], rooms: [], give: [], roles: [] }) {
  for (const f of fields) {
    const ids = [].concat(f.value ?? []).filter(v => typeof v === 'string' && ID.test(v));
    if (f.type === 'channel') out[(f.source || 'text') === 'text' ? 'send' : 'rooms'].push(...ids);
    else if (f.type === 'channels') out.rooms.push(...ids);
    else if (f.type === 'role' || f.type === 'roles') out[f.give || f.given ? 'give' : 'roles'].push(...ids);
    else if (f.type === 'list') for (const row of [].concat(f.value ?? [])) picked((f.fields || []).map(x => ({ ...x, value: row?.[x.key] })), out);
  }
  return out;
}

// { missing: [permissions], off: [{ title, problems }], ok: nombre de sections réglées sans souci, notes: [] }
function scan(guild, product, sections = []) {
  const me = guild.members.me;
  const admin = me.permissions.has(P.Administrator);
  const missing = admin ? [] : (NEEDS[product] || []).filter(k => !me.permissions.has(P[k]));
  const off = [];
  let ok = 0;
  for (const sec of sections) {
    const fields = sec.fields || [];
    // Un module éteint n'a pas besoin d'être réparé.
    if (fields[0]?.type === 'bool' && !fields[0].value) continue;
    const got = picked(fields);
    const rooms = [...new Set([...got.send, ...got.rooms])], roles = [...new Set([...got.give, ...got.roles])].filter(id => id !== guild.id);
    if (!rooms.length && !roles.length) continue;
    const problems = [];
    const lostRooms = rooms.filter(id => !guild.channels.cache.has(id)).length, lostRoles = roles.filter(id => !guild.roles.cache.has(id)).length;
    if (lostRooms) problems.push(lostRooms > 1 ? `${lostRooms} salons réglés n’existent plus` : 'un salon réglé n’existe plus');
    if (lostRoles) problems.push(lostRoles > 1 ? `${lostRoles} rôles réglés n’existent plus` : 'un rôle réglé n’existe plus');
    const mute = [...new Set(got.send)].map(id => guild.channels.cache.get(id)).filter(c => c && !c.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages]));
    if (mute.length) problems.push(`je ne peux pas écrire dans ${few(mute.map(c => `<#${c.id}>`))}`);
    const give = [...new Set(got.give)].map(id => guild.roles.cache.get(id)).filter(Boolean);
    const high = give.filter(r => !r.managed && r.position >= me.roles.highest.position);
    if (high.length) problems.push(`${few(high.map(r => `<@&${r.id}>`))} ${high.length > 1 ? 'sont' : 'est'} au-dessus de mon rôle, je ne peux pas ${high.length > 1 ? 'les' : 'le'} donner`);
    const auto = give.filter(r => r.managed);
    if (auto.length) problems.push(`${few(auto.map(r => `<@&${r.id}>`))} appartient à un bot ou aux boosts, personne ne peut le donner`);
    if (give.length && !admin && !me.permissions.has(P.ManageRoles)) problems.push('il me manque « Gérer les rôles »');
    if (problems.length) off.push({ title: sec.title, problems }); else ok++;
  }
  return { missing, off, ok };
}

// Les réglages du serveur tels que le site les montre. Un bot sans réglages : liste vide ; des réglages illisibles : null.
function sectionsOf(sub, guild) {
  try {
    const settings = require('./botsettings');
    return settings.hasGuildSettings(sub) ? settings.getGuildSettings(sub, require('./runner'), guild.id).sections : [];
  } catch (e) { console.warn(`[diagnostic] ${sub.product} :`, e.message); return null; }
}

// Musique : sans serveur Lavalink, rien ne joue, et rien dans Discord ne le montre.
function musicDown(sub, dir) {
  if (!/^Musique/.test(sub.product)) return false;
  try { return !require(path.join(dir, 'src', 'lavalink.js')).isReady(); } catch { return false; }
}

const text = t => new TextDisplayBuilder().setContent(t.slice(0, 1900));
function container(parts, button) {
  const c = new ContainerBuilder();
  parts.filter(Boolean).forEach((p, i) => { if (i) c.addSeparatorComponents(new SeparatorBuilder()); c.addTextDisplayComponents(text(p)); });
  if (button) c.addActionRowComponents(new ActionRowBuilder().addComponents(button));
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

const roleLine = me => `-# À cocher dans Paramètres du serveur, Rôles, <@&${me.roles.botRole?.id || me.roles.highest.id}>.`;
const permLines = missing => missing.map(k => `- ${LABELS[k][0]} (${LABELS[k][1]})`).join('\n');

function panel(guild, sub, dir) {
  const sections = sectionsOf(sub, guild);
  const r = scan(guild, sub.product, sections || []);
  const down = musicDown(sub, dir);
  const n = r.off.length + (r.missing.length ? 1 : 0) + (down ? 1 : 0);
  const me = guild.members.me;
  const ping = Math.round(guild.client?.ws?.ping ?? -1);
  return container([
    `## Diagnostic de ${sub.name || sub.product}\n${n ? `**${n} point${s(n)} à corriger** sur ce serveur.` : sections ? '**Tout est en ordre** sur ce serveur : permissions, rôles et salons.' : 'Mes permissions sont bonnes.'}`,
    !sections && 'Je n’ai pas pu lire mes réglages pour l’instant. Réessaie dans une minute.',
    r.missing.length && `**Permissions qui me manquent**\n${permLines(r.missing)}\n${roleLine(me)}`,
    down && '**Musique**\nAucun serveur de musique ne répond en ce moment. Je réessaie tout seul : si ça dure, préviens le support.',
    r.off.length && `**Réglages à revoir**\n${r.off.slice(0, 12).map(o => `- **${o.title}** : ${o.problems.join(' ; ')}.`).join('\n')}${r.off.length > 12 ? `\n- et ${r.off.length - 12} de plus` : ''}\n-# À corriger sur le site ou avec les commandes du bot.`,
    `-# ${r.ok ? `${r.ok} réglage${s(r.ok)} sans souci · ` : ''}rôle du bot en position ${me.roles.highest.position} sur ${guild.roles.cache.size}${ping > 0 ? ` · ${ping} ms` : ''}`,
  ], new ButtonBuilder().setCustomId('diag_again').setLabel('Vérifier à nouveau').setStyle(ButtonStyle.Secondary));
}

const allowed = (sub, dir, member, userId) => Boolean(member?.permissions?.has?.(P.ManageGuild)) || botowners.isOwner(sub, dir, userId);
const denied = () => container(['## Diagnostic\nCette commande demande la permission « Gérer le serveur ».']);
const secret = p => ({ ...p, flags: p.flags | MessageFlags.Ephemeral });

function slash(sub, dir) {
  return {
    data: new SlashCommandBuilder().setName('diagnostic').setDescription('Trouver ce qui empêche le bot de marcher sur ce serveur').setDefaultMemberPermissions(P.ManageGuild),
    // Un bot à préfixe peut tomber sur cette commande avec un message : attach s'en occupe déjà.
    execute: i => {
      if (!i?.isChatInputCommand?.()) return undefined;
      if (!i.guild) return i.reply(secret(container(['## Diagnostic\nÀ utiliser sur un serveur.'])));
      return i.reply(secret(allowed(sub, dir, i.member, i.user.id) ? panel(i.guild, sub, dir) : denied()));
    },
  };
}

// <préfixe>diagnostic, « @bot diagnostic » et le bouton « Vérifier à nouveau ».
function attach(client, sub, dir) {
  client.on('messageCreate', async message => {
    if (!message.guild || message.author?.bot || !message.content || message.content.length > 60) return;
    const m = /^(\S{1,10}?|<@!?\d+>\s*)(?:diagnostic|diag)$/i.exec(message.content.trim());
    if (!m) return;
    const mention = /^<@!?(\d+)>/.exec(m[1]);
    if (mention) { if (mention[1] !== client.user?.id) return; } else {
      const p = botowners.prefixOf(dir, message.guild.id);
      if (!p || m[1].toLowerCase() !== p.toLowerCase()) return;
    }
    await message.channel.send(allowed(sub, dir, message.member, message.author.id) ? panel(message.guild, sub, dir) : denied()).catch(() => {});
  });
  client.on('interactionCreate', async i => {
    if (!i.isButton?.() || i.customId !== 'diag_again' || !i.guild) return;
    const p = allowed(sub, dir, i.member, i.user.id) ? panel(i.guild, sub, dir) : null;
    await (p ? i.update({ components: p.components, allowedMentions: p.allowedMentions }) : i.reply(secret(denied()))).catch(() => {});
  });
}

// À l'arrivée sur un serveur : un message privé au propriétaire du bot, avec ce qui manque pour que tout marche.
function welcome(client, sub, dir) {
  client.on('guildCreate', async guild => {
    try {
      const ownerId = String(sub.ownerId || '');
      if (!ID.test(ownerId) || !guild.members?.me) return;
      const user = await client.users.fetch(ownerId);
      const { missing } = scan(guild, sub.product);
      const prefix = botowners.prefixOf(dir);
      const help = client.commands?.has('help') ? '`/help`' : prefix ? `\`${prefix}help\`` : '';
      await user.send(container([
        `## ${sub.name || sub.product} est arrivé sur ${guild.name}`,
        `${guild.memberCount} membre${s(guild.memberCount)}${help ? `. Les commandes sont dans ${help}` : ''}.\nPour vérifier tes réglages plus tard : \`/diagnostic\`.`,
        missing.length ? `**Il me manque des permissions**\n${permLines(missing)}\n-# À cocher sur le serveur, dans Paramètres, Rôles, « ${guild.members.me.roles.botRole?.name || sub.name || 'le rôle du bot'} ».` : 'J’ai toutes les permissions qu’il me faut.',
        '-# Ce n’est pas toi qui l’as ajouté ? Désactive « Public Bot » dans le Developer Portal de Discord.',
      ]));
    } catch (e) { if (e.code !== 50007) console.warn('[arrivée]', e.message); } // 50007 : messages privés fermés
  });
}

module.exports = { OWN, NEEDS, LABELS, scan, panel, slash, attach, welcome };
