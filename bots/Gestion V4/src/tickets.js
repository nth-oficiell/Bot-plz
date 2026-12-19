const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits: P, AttachmentBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder
} = require('discord.js');
const store = require('./store');
const logs = require('./logs');
const { payload, COLORS, settings, hasPerm, UserError } = require('./core');

const KEY = 'tickets';
const DEFAULTS = { enabled: false, categoryId: null, staffRoles: [], logChannelId: null, counter: 0, open: {} };
const TYPES = {
  aide: { label: 'Aide générale', emoji: '❓', desc: 'Une question ou besoin d\'aide' },
  bug: { label: 'Signaler un bug', emoji: '🐛', desc: 'Un problème ou dysfonctionnement à signaler' },
  suggestion: { label: 'Suggestion', emoji: '💡', desc: 'Une idée pour améliorer le serveur' },
  autre: { label: 'Autre demande', emoji: '📌', desc: 'Toute autre demande' }
};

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
  const select = new StringSelectMenuBuilder().setCustomId('tk_open_select').setPlaceholder('Choisir le type de demande');
  for (const [value, info] of Object.entries(TYPES)) {
    select.addOptions(new StringSelectMenuOptionBuilder()
      .setLabel(info.label)
      .setValue(value)
      .setDescription(info.desc)
      .setEmoji(info.emoji));
  }
  return payload({
    title: '🎫 Support',
    body: 'Besoin d\'aide ? Choisis le type de demande dans le sélecteur ci-dessous pour ouvrir un ticket privé avec l\'équipe.\n\n-# Un seul ticket ouvert par membre.',
    color: COLORS.gray,
    rows: [new ActionRowBuilder().addComponents(select)],
    footer: 'NexStudio • Support'
  });
}

function ticketControls(channelId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`tk_claim:${channelId}`).setLabel('Réclamer').setEmoji('🙋').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`tk_close:${channelId}`).setLabel('Fermer').setEmoji('🔒').setStyle(ButtonStyle.Secondary)
  );
}

async function openTicket(interaction, type = 'aide') {
  const guild = interaction.guild;
  const cfg = config(guild.id);
  const typeInfo = TYPES[type] || TYPES.aide;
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
  cfg.open[channel.id] = { id, userId: interaction.user.id, type, claimedBy: null, createdAt: Date.now() };
  setConfig(guild.id, cfg);
  const msg = await channel.send({
    ...payload({
      title: `🎫 Ticket #${id}`,
      body: `Bienvenue <@${interaction.user.id}>.\n**Type :** ${typeInfo.emoji} ${typeInfo.label}\n\nUn membre de l'équipe va prendre en charge ta demande. Décris ton problème dans ce salon.`,
      color: COLORS.gray,
      rows: [ticketControls(channel.id)],
      footer: `Ticket #${id} • ${guild.name}`
    }),
    allowedMentions: { users: [interaction.user.id] }
  }).catch(() => null);
  if (msg) await msg.pin().catch(() => {});
  await logs.sendLog(guild, 'Ticket ouvert', `**Ticket :** #${id} <#${channel.id}>\n**Type :** ${typeInfo.emoji} ${typeInfo.label}\n**Membre :** <@${interaction.user.id}> (\`${interaction.user.tag}\`)`, COLORS.green, 'members');
  return interaction.reply(payload({ title: '✅ Ticket créé', body: `Ton ticket est ouvert : <#${channel.id}>\n**Type :** ${typeInfo.emoji} ${typeInfo.label}`, color: COLORS.gray, ephemeral: true }));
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
  return entries.map(([chId, t]) => {
    const typeInfo = TYPES[t.type] || TYPES.aide;
    return `- **#${t.id}** <#${chId}> · ${typeInfo.emoji} ${typeInfo.label} · <@${t.userId}>${t.claimedBy ? ` · réclamé par <@${t.claimedBy}>` : ''}`;
  }).join('\n').slice(0, 3900);
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('tk_')) return false;
  if (cid === 'tk_open') { await openTicket(interaction, 'aide'); return true; }
  if (cid === 'tk_open_select') {
    const type = interaction.values?.[0];
    if (!TYPES[type]) return (await interaction.reply(payload({ title: '❌ Tickets', body: 'Type de demande invalide.', color: COLORS.gray, ephemeral: true })), true);
    await openTicket(interaction, type);
    return true;
  }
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

module.exports = { KEY, DEFAULTS, TYPES, config, setConfig, isStaff, renderPanel, ticketControls, openTicket, closeTicket, transcriptOf, openMessage, onInteraction, canManage: (member, user) => hasPerm(member, user, [P.ManageChannels]) || settings.isOwner(user) || settings.isBuyer(user) };
