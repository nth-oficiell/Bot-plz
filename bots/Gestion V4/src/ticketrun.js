const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ChannelType, PermissionFlagsBits: P, MessageFlags, FileBuilder,
} = require('discord.js');
const T = require('./ticketdata');
const { td, V2, ephemeral, paragraph, modal, ContainerBuilder } = require('./ui');

const NO_MENTIONS = { parse: [] };
const plain = (content) => box(content);
const box = (text, rows = []) => {
  const c = new ContainerBuilder().addTextDisplayComponents(td(text));
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
};
// Un container n'affiche une pièce jointe que si un composant « fichier » la cite.
const withFiles = (payload, files) => {
  for (const f of files) payload.components[0].addFileComponents(new FileBuilder().setURL(`attachment://${f.name}`));
  return { ...payload, files };
};
const button = (id, label, style, emoji) => {
  const b = new ButtonBuilder().setCustomId(id).setStyle(style);
  if (label) b.setLabel(label);
  if (emoji) b.setEmoji(emoji);
  return b;
};

const WRITE = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
const validRoles = (guild, ids) => (ids || []).filter((r) => guild.roles.cache.has(r));

async function sendLog(guild, option, payload, files) {
  const ch = option?.logChannel && guild.channels.cache.get(option.logChannel);
  if (!ch?.isTextBased()) return;
  await ch.send(payload).catch(() => {});
  if (files) await ch.send(withFiles({ components: [new ContainerBuilder()], flags: V2, allowedMentions: NO_MENTIONS }, files)).catch(() => {});
}

/* ----------------------------------- Ouverture ----------------------------------- */

async function openTicket(interaction, optionId, motif) {
  const guild = interaction.guild;
  const d = T.get(guild.id);
  const o = d.options.find((x) => x.id === optionId);
  const reply = (m) => (interaction.deferred ? interaction.editReply(plain(m)) : interaction.reply(ephemeral(m)));
  if (!o) return reply('Cette option n\'existe plus, demande aux administrateurs de renvoyer le panel.');
  const member = interaction.member;

  if (d.panel.forbiddenRoles.some((r) => member.roles.cache.has(r))) return reply('Vous n\'avez pas la permission d\'ouvrir un ticket.');
  if (d.panel.requiredRoles.length && !d.panel.requiredRoles.some((r) => member.roles.cache.has(r))) return reply('Vous n\'avez pas les rôles requis pour ouvrir un ticket.');

  for (const [cid, t] of Object.entries(d.tickets)) {
    if (!guild.channels.cache.has(cid)) { delete d.tickets[cid]; continue; }
    if (t.userId === member.id && !t.closed) return reply(`Vous avez déjà un ticket ouvert : <#${cid}>`);
  }

  if (!interaction.deferred && !interaction.replied) await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const me = guild.members.me;
  const parentId = [o.category, d.settings.defaultCategory].find((id) => id && guild.channels.cache.get(id)?.type === ChannelType.GuildCategory);
  const overwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: member.id, allow: WRITE },
    { id: me.id, allow: [...WRITE, P.ManageChannels, P.ManageMessages] },
    ...validRoles(guild, o.accessRoles).map((id) => ({ id, allow: [...WRITE, P.ManageMessages] })),
  ];
  let channel;
  try {
    channel = await guild.channels.create({
      name: T.channelName(o.name, member), type: ChannelType.GuildText, parent: parentId,
      topic: `Ticket de ${member.user.username} (${member.id})`, permissionOverwrites: overwrites,
      reason: `Ticket ouvert par ${member.user.tag}`,
    });
  } catch (e) {
    return reply(`Impossible de créer le ticket : ${e.message}`);
  }

  d.tickets[channel.id] = { userId: member.id, optionId: o.id, claimedBy: null, createdAt: Date.now(), closed: false, motif: motif || null };
  T.save();

  const ts = Math.floor(Date.now() / 1000);
  const body = `## Ticket ouvert par ${member.user.username}\n${o.openMessage}\n\n**Date de création**\n<t:${ts}:F> (<t:${ts}:R>)${motif ? `\n\n**Motif**\n${motif}` : ''}`;
  const rows = [];
  const btns = [];
  if (d.settings.closeButton) btns.push(button('tk_close', 'Fermer', ButtonStyle.Danger));
  if (d.settings.claimButton) btns.push(button('tk_claim', 'Claim', ButtonStyle.Success));
  if (btns.length) rows.push(new ActionRowBuilder().addComponents(btns));
  const roles = validRoles(guild, o.mentionRoles);
  const mentions = [`<@${member.id}>`, ...roles.map((r) => `<@&${r}>`)].join(' ');
  const payload = box(`${mentions}\n\n${body}`, rows);
  payload.allowedMentions = { parse: [], users: [member.id], roles };
  const msg = await channel.send(payload).catch((e) => { console.error(`[tickets] envoi impossible : ${e.message}`); return null; });
  await msg?.pin().catch(() => {});

  await sendLog(guild, o, box(`## Ticket ouvert\n**Salon :** <#${channel.id}>\n**Auteur :** <@${member.id}>${motif ? `\n**Motif :** ${motif}` : ''}`));
  return interaction.editReply(plain(`Ticket créé : <#${channel.id}>`));
}

/* -------------------------------------- Claim -------------------------------------- */

function patchJson(node, customId, fn) {
  if (node.custom_id === customId) fn(node);
  (node.components || []).forEach((c) => patchJson(c, customId, fn));
}
async function patchButton(message, customId, fn) {
  if (!message) return;
  const comps = message.components.map((c) => c.toJSON());
  comps.forEach((c) => patchJson(c, customId, fn));
  await message.edit({ components: comps, flags: MessageFlags.IsComponentsV2, allowedMentions: NO_MENTIONS }).catch(() => {});
}

async function applyClaim(channel, d, option, claimerId, on) {
  const mode = d.panel.claimMode;
  if (mode === 'off') return;
  const key = mode === 'mute' ? 'SendMessages' : 'ViewChannel';
  for (const r of validRoles(channel.guild, option?.accessRoles)) {
    await channel.permissionOverwrites.edit(r, { [key]: on ? false : null }).catch(() => {});
  }
  await channel.permissionOverwrites.edit(claimerId, on ? { ViewChannel: true, SendMessages: true, ReadMessageHistory: true } : { ViewChannel: null, SendMessages: null, ReadMessageHistory: null }).catch(() => {});
}

async function setClaim(channel, member, { silent = false } = {}) {
  const d = T.get(channel.guild.id);
  const t = d.tickets[channel.id];
  const o = d.options.find((x) => x.id === t.optionId);
  t.claimedBy = member.id;
  T.save();
  await applyClaim(channel, d, o, member.id, true);
  const msgs = await channel.messages.fetchPinned().catch(() => null);
  const first = msgs?.find((m) => m.author.id === channel.client.user.id && JSON.stringify(m.components.map((c) => c.toJSON())).includes('tk_claim'));
  await patchButton(first, 'tk_claim', (b) => { b.label = 'Unclaim'; b.style = ButtonStyle.Secondary; });
  if (!silent) await channel.send(box(`Ticket claim par <@${member.id}>`)).catch(() => {});
}

async function clearClaim(channel) {
  const d = T.get(channel.guild.id);
  const t = d.tickets[channel.id];
  const o = d.options.find((x) => x.id === t.optionId);
  const by = t.claimedBy;
  t.claimedBy = null;
  T.save();
  await applyClaim(channel, d, o, by, false);
  const msgs = await channel.messages.fetchPinned().catch(() => null);
  const first = msgs?.find((m) => m.author.id === channel.client.user.id && JSON.stringify(m.components.map((c) => c.toJSON())).includes('tk_claim'));
  await patchButton(first, 'tk_claim', (b) => { b.label = 'Claim'; b.style = ButtonStyle.Success; });
  await channel.send(box(`Ticket unclaim par <@${by}>`)).catch(() => {});
}

// Renvoie un message d'erreur ou null si le claim a ete fait
async function tryClaim(channel, member) {
  const d = T.get(channel.guild.id);
  const t = d.tickets[channel.id];
  const o = d.options.find((x) => x.id === t.optionId);
  if (t.closed) return 'Ce ticket est fermé.';
  if (t.userId === member.id) return 'Vous ne pouvez pas auto-claim';
  if (!T.isStaff(member, o)) return 'Vous n\'avez pas la permission de claim ce ticket';
  if (t.claimedBy === member.id) { await clearClaim(channel); return null; }
  if (t.claimedBy) return `Ce ticket est déjà claim par <@${t.claimedBy}>`;
  await setClaim(channel, member);
  return null;
}

/* -------------------------------------- Fermeture -------------------------------------- */

async function rateDm(author, guild, t, channelName) {
  const menu = new StringSelectMenuBuilder().setCustomId(`tk_rate:${guild.id}:${t.claimedBy || 0}:${t.optionId}`).setPlaceholder('Choisissez une note')
    .addOptions([5, 4, 3, 2, 1].map((n) => new StringSelectMenuOptionBuilder().setLabel(`${n} étoile${n > 1 ? 's' : ''}`).setValue(String(n))));
  await author.send(box(`## Notation\nVotre ticket \`${channelName}\` est fermé. Comment évaluez-vous le support ?`, [new ActionRowBuilder().addComponents(menu)])).catch(() => {});
}

async function closeTicket(guild, channel, closer, reason, { leave = false } = {}) {
  const d = T.get(guild.id);
  const t = d.tickets[channel.id];
  if (!t || t.closed) return false;
  const o = d.options.find((x) => x.id === t.optionId);
  const author = await guild.members.fetch(t.userId).catch(() => null);

  const needTranscript = d.settings.transcriptDm || o?.logChannel;
  const tr = needTranscript ? await T.buildTranscript(channel) : null;
  const file = tr ? [{ attachment: tr.buffer, name: tr.name }] : null;

  if (d.settings.transcriptDm && author && file) {
    await author.send(withFiles(box(`Votre ticket a été fermé, voici le transcript du ticket : \`${channel.name}\``), file)).catch(() => {});
  }
  await sendLog(guild, o, box(`## Ticket fermé\n**Ticket :** \`${channel.name}\`\n**Auteur :** <@${t.userId}>\n**Fermé par :** ${closer ? `<@${closer.id}>` : 'Automatique'}${t.claimedBy ? `\n**Claim par :** <@${t.claimedBy}>` : ''}\n**Raison :** ${reason || 'Aucune raison'}`), file);
  if (d.settings.rating && author) await rateDm(author, guild, t, channel.name);

  if (leave || d.settings.autoDelete) {
    delete d.tickets[channel.id];
    T.save();
    if (!leave) await channel.send(box('Suppression du ticket en cours...')).catch(() => {});
    setTimeout(() => channel.delete('Ticket fermé').catch(() => {}), leave ? 0 : 5000);
    return true;
  }

  t.closed = true;
  T.save();
  if (author) await channel.permissionOverwrites.edit(t.userId, { ViewChannel: false }).catch(() => {});
  await channel.send(box(`## Ticket fermé\nFermé par ${closer ? `<@${closer.id}>` : 'le système'}${reason ? `\n\n**Raison**\n${reason}` : ''}`, [
    new ActionRowBuilder().addComponents(button('tk_reopen', 'Rouvrir', ButtonStyle.Success), button('tk_delete', 'Supprimer', ButtonStyle.Danger)),
  ])).catch(() => {});
  return true;
}

async function reopenTicket(guild, channel, member) {
  const d = T.get(guild.id);
  const t = d.tickets[channel.id];
  if (!t || !t.closed) return 'Ce ticket n\'est pas fermé.';
  const o = d.options.find((x) => x.id === t.optionId);
  if (!T.isStaff(member, o)) return 'Vous n\'avez pas la permission de rouvrir ce ticket.';
  t.closed = false;
  T.save();
  if (guild.members.cache.has(t.userId) || await guild.members.fetch(t.userId).catch(() => null)) {
    await channel.permissionOverwrites.edit(t.userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true }).catch(() => {});
  }
  await channel.send(box(`Ticket rouvert par <@${member.id}>`)).catch(() => {});
  return null;
}

async function sendTranscript(channel, requester, reply) {
  const tr = await T.buildTranscript(channel);
  const files = [{ attachment: tr.buffer, name: tr.name }];
  await channel.send(withFiles(box(`Transcript du ticket : \`${channel.name}\``), files)).catch(() => {});
  const ok = await requester.send(withFiles(box(`Voici le transcript du ticket : \`${channel.name}\``), [{ attachment: tr.buffer, name: tr.name }])).then(() => true).catch(() => false);
  if (!ok) reply('Impossible de vous envoyer le transcript en MP (vos messages privés sont fermés).');
}

/* ------------------------------------ Interactions ------------------------------------ */

const ticketOf = (interaction) => {
  const d = T.get(interaction.guild.id);
  const t = d.tickets[interaction.channelId];
  return { d, t, o: t && d.options.find((x) => x.id === t.optionId) };
};

async function onInteraction(interaction) {
  const id = interaction.customId;
  const [head, ...args] = id.split(':');

  // Notation en MP
  if (head === 'tk_rate' && interaction.isStringSelectMenu()) {
    const [guildId, claimer, optionId] = args;
    const n = Number(interaction.values[0]);
    const guild = interaction.client.guilds.cache.get(guildId);
    if (guild) {
      const d = T.get(guildId);
      if (claimer !== '0') (d.stars[claimer] ??= []).push(n);
      T.save();
      const o = d.options.find((x) => x.id === optionId);
      await sendLog(guild, o, box(`## Notation\n**Auteur :** <@${interaction.user.id}>\n**Note :** ${n}/5${claimer !== '0' ? `\n**Staff :** <@${claimer}>` : ''}`));
    }
    return interaction.update(box(`## Notation\nMerci pour votre avis : ${n}/5`));
  }

  if (!interaction.guild) return;

  // Ouverture
  if ((head === 'tk_open_select' && interaction.isStringSelectMenu()) || (head === 'tk_open' && interaction.isButton())) {
    const optionId = head === 'tk_open' ? args[0] : interaction.values[0];
    const d = T.get(interaction.guild.id);
    const o = d.options.find((x) => x.id === optionId);
    if (o?.motifs?.length) {
      const menu = new StringSelectMenuBuilder().setCustomId('motif').setPlaceholder('Choisissez un motif')
        .addOptions(o.motifs.map((m) => new StringSelectMenuOptionBuilder().setLabel(m.slice(0, 100)).setValue(m.slice(0, 100))));
      return interaction.showModal(modal(`tk_m_motif:${o.id}`, 'Ouvrir un ticket', [['Motif', menu]]));
    }
    const r = await openTicket(interaction, optionId, null);
    if (interaction.isStringSelectMenu()) interaction.message.edit({ components: interaction.message.components.map((c) => c.toJSON()), flags: interaction.message.flags.has(MessageFlags.IsComponentsV2) ? MessageFlags.IsComponentsV2 : undefined }).catch(() => {});
    return r;
  }
  if (head === 'tk_m_motif' && interaction.isModalSubmit()) {
    return openTicket(interaction, args[0], interaction.fields.getStringSelectValues('motif')[0]);
  }

  // Boutons du ticket
  const { d, t, o } = ticketOf(interaction);
  if (!t) return interaction.reply(ephemeral('Ce salon n\'est plus un ticket enregistré.'));
  const member = interaction.member;
  const staff = T.isStaff(member, o);

  switch (head) {
    case 'tk_close':
      if (!staff && t.userId !== member.id) return interaction.reply(ephemeral('Vous n\'avez pas la permission de fermer ce ticket.'));
      return interaction.showModal(modal('tk_m_close', 'Clôture du ticket', [['Raison de la clôture', paragraph('reason', false, { max: 500 })]]));
    case 'tk_m_close': {
      if (!staff && t.userId !== member.id) return interaction.reply(ephemeral('Vous n\'avez pas la permission de fermer ce ticket.'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await closeTicket(interaction.guild, interaction.channel, member, interaction.fields.getTextInputValue('reason').trim());
      return interaction.editReply(plain('Ticket fermé.')).catch(() => {});
    }
    case 'tk_claim': {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const err = await tryClaim(interaction.channel, member);
      return interaction.editReply(plain(err || 'Action effectuée.'));
    }
    case 'tk_reopen': {
      const err = await reopenTicket(interaction.guild, interaction.channel, member);
      if (err) return interaction.reply(ephemeral(err));
      await interaction.reply(ephemeral('Ticket rouvert.'));
      return interaction.message.delete().catch(() => {});
    }
    case 'tk_delete':
      if (!staff) return interaction.reply(ephemeral('Vous n\'avez pas la permission de supprimer ce ticket.'));
      await interaction.reply(ephemeral('Suppression du ticket en cours...'));
      delete d.tickets[interaction.channelId];
      T.save();
      return setTimeout(() => interaction.channel.delete('Ticket supprimé').catch(() => {}), 3000);
  }
}

/* -------------------------------- Messages & commandes -------------------------------- */

const LINK = /(https?:\/\/|discord\.gg\/|discord\.com\/invite\/|www\.)\S+/i;
const bursts = new Map();

async function onMessage(message) {
  const d = T.peek(message.guild.id);
  const t = d?.tickets?.[message.channelId];
  if (!t || t.closed) return false;
  const full = T.get(message.guild.id);
  const o = full.options.find((x) => x.id === t.optionId);
  const member = message.member;
  if (!member) return false;
  const staff = T.isStaff(member, o);

  if (!staff) {
    if (!full.settings.allowLinks && LINK.test(message.content)) {
      await message.delete().catch(() => {});
      const w = await message.channel.send(plain(`<@${member.id}> les liens ne sont pas autorisés dans les tickets.`)).catch(() => null);
      if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
      return true;
    }
    if (!full.settings.allowSpam) {
      const k = `${message.channelId}:${member.id}`;
      const now = Date.now();
      const list = (bursts.get(k) || []).filter((x) => now - x < 5000);
      list.push(now);
      bursts.set(k, list);
      if (list.length > 5) {
        await message.delete().catch(() => {});
        if (list.length === 6) {
          const w = await message.channel.send(plain(`<@${member.id}> merci de ne pas spam.`)).catch(() => null);
          if (w) setTimeout(() => w.delete().catch(() => {}), 5000);
        }
        return true;
      }
    }
  } else if (full.settings.autoclaim && !t.claimedBy && t.userId !== member.id && !message.author.bot) {
    await setClaim(message.channel, member);
  }
  return false;
}

const mentionId = (s) => s?.match(/^<[@#&!]*(\d{17,20})>$/)?.[1] || (/^\d{17,20}$/.test(s || '') ? s : null);

// Commandes : renvoie true si la commande a ete traitee
async function onCommand(message, cmd, args) {
  const names = ['rename', 'claim', 'unclaim', 'reopen', 'transcript', 'stars', 'ticketadd', 'ticketremove', 'close'];
  if (!names.includes(cmd)) return false;
  const reply = (m) => message.channel.send(plain(require('./settings').withPrefix(m, guild.id))).catch(() => {});
  const guild = message.guild;
  const d = T.get(guild.id);
  const member = message.member;

  if (cmd === 'stars') {
    if (!T.ADMIN(member)) return true;
    const id = mentionId(args[0]);
    if (!id) { await reply('Utilisation : `+stars <@user>`'); return true; }
    const list = d.stars[id] || [];
    const avg = list.length ? (list.reduce((a, b) => a + b, 0) / list.length).toFixed(2) : '0';
    await message.channel.send({ ...box(`## Notes de <@${id}>\n**Moyenne :** ${avg}/5\n**Nombre de notes :** ${list.length}`) });
    return true;
  }

  let channel = message.channel;
  if (cmd === 'transcript' || cmd === 'reopen') {
    const cid = mentionId(args[0]);
    if (cid && guild.channels.cache.get(cid)) channel = guild.channels.cache.get(cid);
  }
  const t = d.tickets[channel.id];
  if (!t) { await reply('Cette commande doit être utilisée dans un ticket.'); return true; }
  const o = d.options.find((x) => x.id === t.optionId);
  // L'auteur du ticket peut fermer son ticket et demander son transcript.
  const authorAllowed = t.userId === member.id && (cmd === 'transcript' || cmd === 'close');
  if (!T.isStaff(member, o) && !authorAllowed) return true;

  switch (cmd) {
    case 'rename': {
      const name = args.join(' ').trim();
      if (!name) return await reply('Utilisation : `+rename <nom>`'), true;
      await channel.setName(name.slice(0, 100)).then(() => reply(`Le ticket a été renommé en \`${name.slice(0, 100)}\``)).catch((e) => reply(`Impossible de renommer : ${e.message}`));
      break;
    }
    case 'claim': { const err = await tryClaim(channel, member); if (err) await reply(err); break; }
    case 'unclaim':
      if (!t.claimedBy) await reply('Ce ticket n\'est pas claim.');
      else if (t.claimedBy !== member.id && !T.ADMIN(member)) await reply('Seul le modérateur qui a claim ce ticket peut le unclaim.');
      else await clearClaim(channel);
      break;
    case 'reopen': { const err = await reopenTicket(guild, channel, member); if (err) await reply(err); break; }
    case 'transcript': await sendTranscript(channel, message.author, reply); break;
    case 'close':
      if (t.closed) await reply('Ce ticket est déjà fermé.');
      else await closeTicket(guild, channel, member, args.join(' ').trim());
      break;
    case 'ticketadd': case 'ticketremove': {
      const id = mentionId(args[0]);
      if (!id) return await reply(`Utilisation : \`+${cmd} <@user/@role>\``), true;
      const add = cmd === 'ticketadd';
      await channel.permissionOverwrites.edit(id, add ? { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true } : { ViewChannel: false })
        .then(() => reply(add ? `<@${id}> a été ajouté au ticket.` : `<@${id}> a été retiré du ticket.`))
        .catch((e) => reply(`Action impossible : ${e.message}`));
      break;
    }
  }
  return true;
}

async function onLeave(member) {
  const d = T.peek(member.guild.id);
  if (!d?.settings?.closeOnLeave) return;
  for (const [cid, t] of Object.entries(d.tickets || {})) {
    if (t.userId !== member.id || t.closed) continue;
    const channel = member.guild.channels.cache.get(cid);
    if (channel) await closeTicket(member.guild, channel, null, 'Le membre a quitté le serveur', { leave: true });
  }
}

module.exports = { onInteraction, onMessage, onCommand, onLeave };
