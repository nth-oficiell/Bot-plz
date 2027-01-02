const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ChannelType, PermissionFlagsBits: P, MessageFlags,
} = require('discord.js');
const T = require('./ticketdata');
const permctx = require('./permctx');
const { td, V2, ephemeral, paragraph, modal, ContainerBuilder } = require('./ui');

const NO_MENTIONS = { parse: [] };
const plain = (content) => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(content))], flags: V2, allowedMentions: NO_MENTIONS });
const box = (text, rows = []) => {
  const c = new ContainerBuilder().addTextDisplayComponents(td(text));
  for (const r of rows) c.addActionRowComponents(r);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
};
const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
// Quand, en gris sous un message du ticket.
const when = () => `\n-# <t:${Math.floor(Date.now() / 1000)}:f>`;

const WRITE = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
const validRoles = (guild, ids) => (ids || []).filter((r) => guild.roles.cache.has(r));

async function sendLog(guild, option, payload, files) {
  const id = option?.logChannel || require('./logs').getChannelId(guild.id, 'ticketlog');
  const ch = id && guild.channels.cache.get(id);
  if (!ch?.isTextBased()) return;
  await ch.send(payload).catch(() => {});
  if (files) await ch.send({ files, allowedMentions: NO_MENTIONS }).catch(() => {});
}

/* ----------------------------------- Ouverture ----------------------------------- */

// La catégorie du type, sinon celle des tickets. Discord n'accepte que 50 salons par catégorie : pleine, on prend l'autre, ou aucune.
const categorie = (guild, d, o) => [o.category, d.settings.defaultCategory].find((id) => id && guild.channels.cache.get(id)?.type === ChannelType.GuildCategory && [...guild.channels.cache.values()].filter((c) => c.parentId === id).length < 50);

const opening = new Set(); // ouvertures en cours : un double clic ne crée pas deux tickets

// Pourquoi cette personne ne peut pas ouvrir ce ticket, ou rien si elle peut. Dit avant le formulaire, pas après l'avoir rempli.
function refus(guild, d, o, member) {
  if (!o) return 'Ce type de ticket n’existe plus : demande à un administrateur de renvoyer le panneau.';
  if (d.panel.forbiddenRoles.some((r) => member.roles.cache.has(r))) return 'Un de tes rôles t’empêche d’ouvrir un ticket.';
  if (d.panel.requiredRoles.length && !d.panel.requiredRoles.some((r) => member.roles.cache.has(r))) return 'Il te faut un des rôles demandés pour ouvrir un ticket.';
  const mine = [];
  for (const [cid, t] of Object.entries(d.tickets)) {
    if (!guild.channels.cache.has(cid)) { delete d.tickets[cid]; continue; }
    if (t.userId === member.id && !t.closed) mine.push(`<#${cid}>`);
  }
  if (mine.length < Math.max(1, d.settings.maxOpen)) return null;
  return mine.length > 1 ? `Tu as déjà ${mine.length} tickets ouverts : ${mine.join(', ')}` : `Tu as déjà un ticket ouvert : ${mine[0]}`;
}

async function openTicket(interaction, optionId, motif) {
  const guild = interaction.guild;
  const d = T.get(guild.id);
  const o = d.options.slice(0, T.LIMITS.options).find((x) => x.id === optionId);
  const reply = (m) => (interaction.deferred ? interaction.editReply(plain(m)) : interaction.reply(ephemeral(m)));
  const member = interaction.member, non = refus(guild, d, o, member);
  if (non) return reply(non);

  const key = `${guild.id}:${member.id}`;
  if (opening.has(key)) return reply('Ton ticket est en cours de création.');
  opening.add(key);
  if (!interaction.deferred && !interaction.replied) await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch((e) => { opening.delete(key); throw e; });

  const me = guild.members.me;
  const number = d.count = (d.count || 0) + 1;
  const overwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: member.id, allow: WRITE },
    { id: me.id, allow: [...WRITE, P.ManageChannels, P.ManageMessages] },
    ...validRoles(guild, o.accessRoles).map((id) => ({ id, allow: [...WRITE, P.ManageMessages] })),
  ];
  let channel;
  try {
    channel = await guild.channels.create({
      name: T.channelName(o.name, member, number), type: ChannelType.GuildText, parent: categorie(guild, d, o),
      topic: `Ticket de ${member.user.username} (${member.id})`, permissionOverwrites: overwrites,
      reason: `Ticket ouvert par ${member.user.tag}`,
    });
  } catch (e) {
    return reply(`Je n’ai pas pu créer le ticket : ${e.message}`);
  } finally {
    opening.delete(key);
  }

  d.tickets[channel.id] = { userId: member.id, optionId: o.id, claimedBy: null, createdAt: Date.now(), closed: false, motif: motif || null, n: number };
  T.save();

  const ts = Math.floor(Date.now() / 1000);
  const body = `## Ticket de ${member.user.username}\n${o.openMessage}${motif ? `\n\n**Motif :** ${motif}` : ''}\n-# Ouvert par <@${member.id}> <t:${ts}:f>`;
  const rows = [];
  const btns = [];
  if (d.settings.closeButton) btns.push(button('tk_close', 'Fermer', ButtonStyle.Danger));
  if (d.settings.claimButton) btns.push(button('tk_claim', 'Prendre en charge', ButtonStyle.Success));
  if (btns.length) rows.push(new ActionRowBuilder().addComponents(btns));
  const roles = validRoles(guild, o.mentionRoles);
  const mentions = [`<@${member.id}>`, ...roles.map((r) => `<@&${r}>`)].join(' ');
  const payload = box(body, rows);
  payload.components.unshift(td(mentions));
  payload.allowedMentions = { parse: [], users: [member.id], roles };
  // Le membre a son ticket tout de suite ; l'épingle et le journal suivent sans le faire attendre.
  const open = box(`Ton ticket est ouvert : <#${channel.id}>`, [new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Aller au ticket').setURL(`https://discord.com/channels/${guild.id}/${channel.id}`))]);
  const [msg] = await Promise.all([
    channel.send(payload).catch((e) => { console.error(`[tickets] envoi impossible : ${e.message}`); return null; }),
    interaction.editReply(open).catch(() => {}),
  ]);
  if (msg) { if (d.tickets[channel.id]) d.tickets[channel.id].msgId = msg.id; T.save(); msg.pin?.().catch(() => {}); }
  sendLog(guild, o, box(`## Ticket ouvert\n**Salon :** <#${channel.id}>\n**Auteur :** <@${member.id}>${motif ? `\n**Motif :** ${motif}` : ''}${when()}`));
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

// Message d'ouverture du ticket (celui qui porte le bouton Claim)
async function claimMessage(channel, t) {
  if (t.msgId) {
    const m = await channel.messages.fetch(t.msgId).catch(() => null);
    if (m) return m;
  }
  const pins = await channel.messages.fetchPins?.().catch(() => null);
  const list = pins?.items ? pins.items.map((x) => x.message || x) : [];
  return list.find((m) => m.author?.id === channel.client.user.id && JSON.stringify(m.components.map((c) => c.toJSON())).includes('tk_claim')) || null;
}

async function applyClaim(channel, d, option, claimerId, on) {
  const mode = d.panel.claimMode;
  if (mode === 'off') return;
  const key = mode === 'mute' ? 'SendMessages' : 'ViewChannel';
  await Promise.all(validRoles(channel.guild, option?.accessRoles).map((r) => channel.permissionOverwrites.edit(r, { [key]: !on }).catch(() => {})));
  await channel.permissionOverwrites.edit(claimerId, on ? { ViewChannel: true, SendMessages: true, ReadMessageHistory: true } : { ViewChannel: null, SendMessages: null, ReadMessageHistory: null }).catch(() => {});
}

// Le bouton dit ce qu'il fera. Cliqué, son message se modifie avec la réponse au clic : un seul envoi.
const CLAIM = (on) => (b) => { b.label = on ? 'Ne plus prendre en charge' : 'Prendre en charge'; b.style = on ? ButtonStyle.Secondary : ButtonStyle.Success; };
async function relabel(channel, t, on, click) {
  if (!click) return patchButton(await claimMessage(channel, t), 'tk_claim', CLAIM(on));
  const comps = click.message.components.map((c) => c.toJSON());
  comps.forEach((c) => patchJson(c, 'tk_claim', CLAIM(on)));
  await click.update({ components: comps, flags: V2, allowedMentions: NO_MENTIONS }).catch(() => {});
}

async function setClaim(channel, member, click) {
  const d = T.get(channel.guild.id);
  const t = d.tickets[channel.id];
  const o = d.options.find((x) => x.id === t.optionId);
  t.claimedBy = member.id;
  T.save();
  await Promise.all([
    relabel(channel, t, true, click),
    applyClaim(channel, d, o, member.id, true),
    channel.send(box(`Ticket pris en charge par <@${member.id}>${when()}`)).catch(() => {}),
  ]);
}

async function clearClaim(channel, click) {
  const d = T.get(channel.guild.id);
  const t = d.tickets[channel.id];
  const o = d.options.find((x) => x.id === t.optionId);
  const by = t.claimedBy;
  t.claimedBy = null;
  T.save();
  await Promise.all([
    relabel(channel, t, false, click),
    applyClaim(channel, d, o, by, false),
    channel.send(box(`<@${by}> ne prend plus ce ticket en charge.${when()}`)).catch(() => {}),
  ]);
}

// Renvoie un message d'erreur ou null si le claim a ete fait
async function tryClaim(channel, member, click) {
  const d = T.get(channel.guild.id);
  const t = d.tickets[channel.id];
  const o = d.options.find((x) => x.id === t.optionId);
  if (t.userId === member.id) return 'Tu ne peux pas prendre en charge ton propre ticket.';
  if (!T.isStaff(member, o)) return 'Tu n’as pas la permission de prendre ce ticket en charge.';
  if (t.claimedBy === member.id) { await clearClaim(channel, click); return null; }
  if (t.claimedBy) return `Ce ticket est déjà pris en charge par <@${t.claimedBy}>.`;
  await setClaim(channel, member, click);
  return null;
}

/* -------------------------------------- Fermeture -------------------------------------- */

const closing = new Set(); // deux clics en même temps : une seule fermeture, une seule note demandée
async function closeTicket(guild, channel, ...rest) {
  if (closing.has(channel.id)) return false;
  closing.add(channel.id);
  try { return await shut(guild, channel, ...rest); } finally { closing.delete(channel.id); }
}

async function shut(guild, channel, closer, reason, { leave = false } = {}) {
  const d = T.get(guild.id);
  const t = d.tickets[channel.id];
  if (!t || t.closed) return false;
  const o = d.options.find((x) => x.id === t.optionId);
  const author = await guild.members.fetch(t.userId).catch(() => null);

  await sendLog(guild, o, box(`## Ticket fermé\n**Ticket :** \`${channel.name}\`\n**Auteur :** <@${t.userId}>\n**Fermé par :** ${closer ? `<@${closer.id}>` : 'Automatique'}${t.claimedBy ? `\n**Pris en charge par :** <@${t.claimedBy}>` : ''}\n**Raison :** ${reason || '*aucune*'}${when()}`));

  if (leave || d.settings.autoDelete) {
    delete d.tickets[channel.id];
    T.save();
    if (!leave) await channel.send(box('Le ticket va être supprimé.')).catch(() => {});
    setTimeout(() => channel.delete('Ticket fermé').catch(() => {}), leave ? 0 : 5000);
    return true;
  }

  t.closed = true;
  T.save();
  if (author) await channel.permissionOverwrites.edit(t.userId, { ViewChannel: false }).catch(() => {});
  await channel.send(box(`## Ticket fermé${reason ? `\n**Raison :** ${reason}` : ''}\n-# Fermé par ${closer ? `<@${closer.id}>` : 'le bot'} <t:${Math.floor(Date.now() / 1000)}:f>`, [
    new ActionRowBuilder().addComponents(button('tk_reopen', 'Rouvrir', ButtonStyle.Success), button('tk_delete', 'Supprimer', ButtonStyle.Danger)),
  ])).catch(() => {});
  return true;
}

async function reopenTicket(guild, channel, member) {
  const d = T.get(guild.id);
  const t = d.tickets[channel.id];
  if (!t || !t.closed) return 'Ce ticket n’est pas fermé.';
  const o = d.options.find((x) => x.id === t.optionId);
  if (!T.isStaff(member, o)) return 'Tu n’as pas la permission de rouvrir ce ticket.';
  t.closed = false;
  T.save();
  if (guild.members.cache.has(t.userId) || await guild.members.fetch(t.userId).catch(() => null)) {
    await channel.permissionOverwrites.edit(t.userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true }).catch(() => {});
  }
  await channel.send(box(`Ticket rouvert par <@${member.id}>${when()}`)).catch(() => {});
  return null;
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
  if (!interaction.guild) return;

  // Ouverture
  if ((head === 'tk_open_select' && interaction.isStringSelectMenu()) || (head === 'tk_open' && interaction.isButton())) {
    const optionId = head === 'tk_open' ? args[0] : interaction.values[0];
    const d = T.get(interaction.guild.id);
    const o = d.options.slice(0, T.LIMITS.options).find((x) => x.id === optionId);
    if (o?.motifs?.length && !refus(interaction.guild, d, o, interaction.member)) {
      const motifs = o.motifs.slice(0, T.LIMITS.motifs);
      const menu = new StringSelectMenuBuilder().setCustomId('motif').setPlaceholder('Choisis un motif')
        .addOptions(motifs.map((m) => new StringSelectMenuOptionBuilder().setLabel(m.slice(0, 100)).setValue(m.slice(0, 100))));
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
  if (!t) return interaction.reply(ephemeral('Ce salon n’est plus un ticket.'));
  const member = interaction.member;
  const staff = T.isStaff(member, o);

  switch (head) {
    case 'tk_close':
      if (!staff && t.userId !== member.id) return interaction.reply(ephemeral('Tu n’as pas la permission de fermer ce ticket.'));
      return interaction.showModal(modal('tk_m_close', 'Fermer le ticket', [['Raison (facultative)', paragraph('reason', false, { max: 500 })]]));
    case 'tk_m_close':
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await closeTicket(interaction.guild, interaction.channel, member, interaction.fields.getTextInputValue('reason').trim());
      return interaction.editReply(plain('Ticket fermé.')).catch(() => {});
    case 'tk_claim': {
      const err = await tryClaim(interaction.channel, member, interaction);
      return err ? interaction.reply(ephemeral(err)) : null;
    }
    case 'tk_reopen': {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const err = await reopenTicket(interaction.guild, interaction.channel, member);
      if (err) return interaction.editReply(plain(err));
      await interaction.editReply(plain('Ticket rouvert.'));
      return interaction.message.delete().catch(() => {});
    }
    case 'tk_delete':
      if (!staff) return interaction.reply(ephemeral('Tu n’as pas la permission de supprimer ce ticket.'));
      await interaction.reply(ephemeral('Le ticket va être supprimé.'));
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
      const w = await message.channel.send(plain(`<@${member.id}>, les liens ne sont pas autorisés dans les tickets.`)).catch(() => null);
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
          const w = await message.channel.send(plain(`<@${member.id}>, doucement : trop de messages d’affilée.`)).catch(() => null);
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
  const names = ['rename', 'claim', 'unclaim', 'reopen', 'ticketadd', 'ticketremove', 'close'];
  if (!names.includes(cmd)) return false;
  const reply = (m) => message.channel.send(plain(require('./owner').withPrefix(m, message.guild.id))).catch(() => {});
  const guild = message.guild;
  const d = T.get(guild.id);
  const member = message.member;

  let channel = message.channel;
  if (cmd === 'reopen') {
    const cid = mentionId(args[0]);
    if (cid && guild.channels.cache.get(cid)) channel = guild.channels.cache.get(cid);
  }
  const t = d.tickets[channel.id];
  if (!t) { await reply('Utilise cette commande dans un ticket.'); return true; }
  const o = d.options.find((x) => x.id === t.optionId);
  if (!T.isStaff(member, o) && !permctx.isBypass()) return true;

  switch (cmd) {
    case 'rename': {
      const name = args.join(' ').trim();
      if (!name) return await reply('Utilisation : `+rename <nom>`'), true;
      await channel.setName(name.slice(0, 100)).then(() => reply(`Le ticket s’appelle maintenant \`${name.slice(0, 100)}\`.`)).catch((e) => reply(`Je n’ai pas pu le renommer : ${e.message}`));
      break;
    }
    case 'claim': { const err = await tryClaim(channel, member); if (err) await reply(err); break; }
    case 'unclaim':
      if (!t.claimedBy) await reply('Ce ticket n’est pas pris en charge.');
      else if (t.claimedBy !== member.id && !T.ADMIN(member)) await reply('Seul le modérateur qui a pris ce ticket peut le laisser.');
      else await clearClaim(channel);
      break;
    case 'reopen': { const err = await reopenTicket(guild, channel, member); if (err) await reply(err); break; }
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
        .catch((e) => reply(`Je n’ai pas pu le faire : ${e.message}`));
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
