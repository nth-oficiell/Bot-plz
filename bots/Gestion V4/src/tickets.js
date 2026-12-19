const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits: P, AttachmentBuilder } = require('discord.js');
const store = require('./store');
const logs = require('./logs');
const { payload, COLORS, settings, hasPerm, UserError } = require('./core');

const KEY = 'tickets';
const DEFAULTS = { enabled: false, categoryId: null, staffRoles: [], logChannelId: null, counter: 0, open: {} };

function config(guildId) {
  const raw = store.peek(guildId, KEY) || {};
  return { ...DEFAULTS, ...raw, staffRoles: Array.isArray(raw.staffRoles) ? raw.staffRoles : [], open: raw.open && typeof raw.open === 'object' ? raw.open : {} };
}

function setConfig(guildId, patch) {
  const next = { ...config(guildId), ...patch };
  store.set(guildId, KEY, next);
  return next;
}

function isStaff(member, user, guildId, cfg) {
  if (hasPerm(member, user, [P.ManageChannels])) return true;
  return !!member?.roles?.cache?.some(r => cfg.staffRoles.includes(r.id));
}

function renderPanel() {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tk_open').setLabel('Ouvrir un ticket').setEmoji('🎫').setStyle(ButtonStyle.Primary)
  );
  return payload({
    title: 'Support',
    body: 'Besoin d\'aide ? Clique sur le bouton ci-dessous pour ouvrir un ticket privé avec l\'équipe.',
    color: COLORS.blue,
    rows: [row],
    footer: 'Un seul ticket ouvert par membre'
  });
}

function ticketControls(channelId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`tk_claim:${channelId}`).setLabel('Réclamer').setEmoji('🙋').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`tk_close:${channelId}`).setLabel('Fermer').setEmoji('🔒').setStyle(ButtonStyle.Danger)
  );
}

async function openTicket(interaction) {
  const guild = interaction.guild;
  const cfg = config(guild.id);
  const deny = body => interaction.reply(payload({ title: 'Tickets', body, color: COLORS.red, ephemeral: true }));
  if (!cfg.enabled) return deny("Les tickets ne sont pas activés. Un administrateur doit lancer `+ticketconfig activer`.");
  const category = cfg.categoryId ? guild.channels.cache.get(cfg.categoryId) : null;
  if (!category || category.type !== ChannelType.GuildCategory) return deny('La catégorie des tickets est introuvable.');
  const existing = Object.entries(cfg.open).find(([, t]) => t.userId === interaction.user.id);
  if (existing) return deny(`Tu as déjà un ticket ouvert : <#${existing[0]}>.`);
  const me = guild.members.me;
  if (!me?.permissions.has(P.ManageChannels)) return deny('Il me manque la permission « Gérer les salons ».');
  const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles];
  const overwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: interaction.user.id, allow },
    { id: interaction.client.user.id, allow: [...allow, P.ManageChannels, P.EmbedLinks] },
    ...cfg.staffRoles.filter(id => guild.roles.cache.has(id)).map(id => ({ id, allow }))
  ];
  const id = (cfg.counter || 0) + 1;
  const username = interaction.user.username.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 20) || 'membre';
  const channel = await guild.channels.create({
    name: `ticket-${String(id).padStart(4, '0')}-${username}`.slice(0, 95),
    type: ChannelType.GuildText,
    parent: cfg.categoryId,
    permissionOverwrites: overwrites,
    reason: `Ticket ouvert par ${interaction.user.tag}`
  });
  cfg.counter = id;
  cfg.open[channel.id] = { id, userId: interaction.user.id, claimedBy: null, createdAt: Date.now() };
  setConfig(guild.id, cfg);
  const msg = await channel.send({
    ...payload({
      title: `Ticket #${id}`,
      body: `Bienvenue <@${interaction.user.id}>.\nUn membre de l'équipe va prendre en charge ta demande.\n\nDécris ton problème dans ce salon.`,
      color: COLORS.blue,
      rows: [ticketControls(channel.id)],
      footer: guild.name
    }),
    allowedMentions: { users: [interaction.user.id] }
  }).catch(() => null);
  if (msg) await msg.pin().catch(() => {});
  await logs.sendLog(guild, 'Ticket ouvert', `**Ticket :** #${id} <#${channel.id}>\n**Membre :** <@${interaction.user.id}> (\`${interaction.user.tag}\`)`, COLORS.green, 'members');
  return interaction.reply(payload({ title: 'Ticket créé', body: `Ton ticket est ouvert : <#${channel.id}>`, color: COLORS.green, ephemeral: true }));
}

async function transcriptOf(channel) {
  const messages = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  if (!messages) return ChannelTranscriptEmpty();
  const sorted = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const lines = sorted.map(m => {
    const att = m.attachments?.size ? ` [${[...m.attachments.values()].map(a => a.url).join(', ')}]` : '';
    return `[${new Date(m.createdTimestamp).toISOString()}] ${m.author?.tag || m.author?.id}: ${m.content || ''}${att}`;
  });
  return lines.join('\n') || '*Aucun message.*';
}

function ChannelTranscriptEmpty() { return '*Aucun message.*'; }

async function closeTicket(guild, cfg, channelId, byUser, reason) {
  const ticket = cfg.open[channelId];
  if (!ticket) throw new UserError("Aucun ticket ouvert dans ce salon.");
  const ch = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  const transcript = ch ? await transcriptOf(ch) : '';
  const logCh = cfg.logChannelId ? guild.channels.cache.get(cfg.logChannelId) : null;
  const text = `Ticket #${ticket.id}\nMembre : ${ticket.userId}\nFermé par : ${byUser.tag} (${byUser.id})\nRaison : ${reason || 'Aucune'}\n\n${transcript}`;
  if (logCh?.isTextBased()) {
    await logCh.send({
      files: [new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `ticket-${ticket.id}.txt` })],
      allowedMentions: { parse: [] }
    }).catch(() => {});
  }
  delete cfg.open[channelId];
  setConfig(guild.id, cfg);
  if (ch) {
    await ch.send(payload({
      title: 'Ticket fermé',
      body: `Fermé par <@${byUser.id}>.${reason ? `\n**Raison :** ${reason}` : ''}`,
      color: COLORS.gray,
      footer: 'Ce salon sera supprimé dans 3 secondes.'
    })).catch(() => {});
    const timer = setTimeout(() => ch.delete(`Ticket fermé par ${byUser.tag}`).catch(() => {}), 3000);
    if (typeof timer.unref === 'function') timer.unref();
  }
  await logs.sendLog(guild, 'Ticket fermé', `**Ticket :** #${ticket.id}\n**Membre :** <@${ticket.userId}>\n**Fermé par :** <@${byUser.id}>\n**Raison :** ${reason || 'Aucune'}`, COLORS.gray, 'members');
  return ticket;
}

function openMessage(cfg) {
  const entries = Object.entries(cfg.open);
  if (!entries.length) return '*Aucun ticket ouvert.*';
  return entries.map(([chId, t]) => `- **#${t.id}** <#${chId}> · <@${t.userId}>${t.claimedBy ? ` · réclamé par <@${t.claimedBy}>` : ''}`).join('\n').slice(0, 3900);
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('tk_')) return false;
  if (cid === 'tk_open') { await openTicket(interaction); return true; }
  const [head, channelId] = cid.split(':');
  const guild = interaction.guild;
  if (!guild) return false;
  const cfg = config(guild.id);
  const ticket = cfg.open[channelId];
  const err = body => interaction.reply(payload({ title: 'Tickets', body, color: COLORS.red, ephemeral: true }));
  if (!ticket) return (await err('Ce ticket est déjà fermé.'), true);
  if (head === 'tk_claim') {
    if (!isStaff(interaction.member, interaction.user, guild.id, cfg)) return (await err('Seul le staff peut réclamer un ticket.'), true);
    if (ticket.claimedBy === interaction.user.id) return (await err('Tu as déjà réclamé ce ticket.'), true);
    ticket.claimedBy = interaction.user.id;
    setConfig(guild.id, cfg);
    const ch = guild.channels.cache.get(channelId);
    if (ch?.isTextBased()) await ch.send(payload({ title: 'Ticket réclamé', body: `<@${interaction.user.id}> prend en charge ce ticket.`, color: COLORS.blue, footer: `Ticket #${ticket.id}` })).catch(() => {});
    return (await interaction.reply(payload({ title: 'Ticket réclamé', body: 'Tu prends en charge ce ticket.', color: COLORS.green, ephemeral: true })), true);
  }
  if (head === 'tk_close') {
    if (interaction.user.id !== ticket.userId && !isStaff(interaction.member, interaction.user, guild.id, cfg)) return (await err('Tu ne peux pas fermer ce ticket.'), true);
    await interaction.reply(payload({ title: 'Ticket fermé', body: 'Fermeture du ticket en cours.', color: COLORS.green, ephemeral: true }));
    await closeTicket(guild, cfg, channelId, interaction.user, 'Bouton de fermeture');
    return true;
  }
  return false;
}

module.exports = { KEY, DEFAULTS, config, setConfig, isStaff, renderPanel, ticketControls, openTicket, closeTicket, transcriptOf, openMessage, onInteraction, canManage: (member, user) => hasPerm(member, user, [P.ManageChannels]) || settings.isOwner(user) || settings.isBuyer(user) };
