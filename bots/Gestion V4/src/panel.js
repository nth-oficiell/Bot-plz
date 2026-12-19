const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, PermissionFlagsBits: P
} = require('discord.js');
const store = require('./store');
const settings = require('./settings');
const { payload, COLORS, onOff } = require('./core');
const logs = require('./logs');
const tickets = require('./tickets');
const verify = require('./verify');
const reactionroles = require('./reactionroles');
const autoresponder = require('./autoresponder');
const sticky = require('./sticky');
const suggestions = require('./suggestions');
const invites = require('./invites');
const automod = require('./automod');
const leave = require('./leave');
const ghostping = require('./ghostping');

const VIEWS = {
  home: 'Accueil',
  welcome: 'Bienvenue',
  leave: 'Départ',
  soutien: 'Soutien',
  honeypot: 'Honeypot',
  container: 'Container',
  ghostping: 'Ghostping',
  automod: 'Automod',
  thresholds: 'Seuils',
  exempt: 'Exemptions',
  badwords: 'Mots interdits',
  logs: 'Logs',
  autoresponder: 'Répondeur',
  sticky: 'Sticky',
  tickets: 'Tickets',
  verify: 'Vérification',
  reactionroles: 'Réactions',
  suggestions: 'Suggestions',
  invites: 'Invitations',
  autorole: 'Autorole',
  modrole: 'Modrole',
  muterole: 'Mute'
};

const DESCS = {
  welcome: 'Messages de bienvenue sur le serveur et en message privé.',
  leave: 'Message envoyé quand un membre quitte le serveur.',
  soutien: 'Rôle selon le statut Discord ou le tag du serveur.',
  honeypot: 'Salon piège avec sanction automatique.',
  container: 'Créer et envoyer des containers Components V2.',
  ghostping: 'Mention temporaire à chaque nouveau membre.',
  automod: 'Antilien, anti-invite, antispam, anticaps et antimentions.',
  thresholds: 'Seuils de déclenchement de l\'automod.',
  exempt: 'Rôles et salons exemptés de l\'automod.',
  badwords: 'Mots interdits supprimés automatiquement.',
  logs: 'Salon des logs et événements enregistrés.',
  autoresponder: 'Réponses automatiques aux déclencheurs.',
  sticky: 'Messages maintenus en bas des salons.',
  tickets: 'Panneau et configuration des tickets.',
  verify: 'Bouton de vérification et rôle à donner.',
  reactionroles: 'Rôles obtenus en réagissant aux messages.',
  suggestions: 'Salon des suggestions et votes.',
  invites: 'Suivi des invitations et classement.',
  autorole: 'Rôles donnés aux nouveaux membres.',
  modrole: 'Rôles autorisés à modérer.',
  muterole: 'Rôle ajouté pendant les mutes.'
};

const MODULE_VIEWS = Object.keys(VIEWS).filter(view => view !== 'home');
const TOGGLES = ['leave', 'tickets', 'verify', 'suggestions', 'invites'];
const OPENABLE = ['welcome', 'soutien', 'honeypot', 'container'];
const AM_KEYS = [['antilink', 'Antilien'], ['antiinvite', 'Anti-invite'], ['antispam', 'Antispam'], ['anticaps', 'Anticaps'], ['antimention', 'Antimention']];
const LOG_EVENTS = [['messages', 'Messages'], ['moderation', 'Modération'], ['members', 'Membres']];
const SANCTIONS = { ban: 'Bannissement', kick: 'Expulsion', mute: 'Exclusion 24h' };
const FOOTER = '© NexStudio';

const channelOrNone = id => (id ? `<#${id}>` : 'Aucun');
const roleOrNone = id => (id ? `<@&${id}>` : 'Aucun');
const clip = (s, n = 80) => {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
};
const roleList = (guildId, key) => {
  const roles = store.peek(guildId, key)?.roles;
  return Array.isArray(roles) ? roles : [];
};
const leaveCfg = guildId => ({ ...leave.DEFAULTS, ...(store.peek(guildId, 'leave') || {}) });

function moduleSelect(uid) {
  const menu = new StringSelectMenuBuilder().setCustomId(`pnl_nav:${uid}`).setPlaceholder('Choisir un module');
  for (const view of MODULE_VIEWS) {
    menu.addOptions(new StringSelectMenuOptionBuilder().setLabel(VIEWS[view]).setValue(view));
  }
  return new ActionRowBuilder().addComponents(menu);
}

function backRow(uid) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pnl_back:${uid}`).setLabel('Retour').setStyle(ButtonStyle.Secondary)
  );
}

function toggleState(guild, view) {
  const gid = guild.id;
  if (view === 'leave') return leaveCfg(gid).enabled;
  if (view === 'tickets') return tickets.config(gid).enabled;
  if (view === 'verify') return verify.config(gid).enabled;
  if (view === 'suggestions') return suggestions.config(gid).enabled;
  if (view === 'invites') return invites.config(gid).enabled;
  return false;
}

function controlRows(guild, uid, view) {
  if (OPENABLE.includes(view)) {
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pnl_open:${uid}:${view}`).setLabel('Ouvrir').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`pnl_back:${uid}`).setLabel('Retour').setStyle(ButtonStyle.Secondary)
    )];
  }
  if (TOGGLES.includes(view)) {
    const on = toggleState(guild, view);
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pnl_toggle:${uid}:${view}`).setLabel(on ? 'Désactiver' : 'Activer').setStyle(on ? ButtonStyle.Danger : ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`pnl_back:${uid}`).setLabel('Retour').setStyle(ButtonStyle.Secondary)
    )];
  }
  if (view === 'automod') {
    const a = automod.settings(guild.id);
    const menu = new StringSelectMenuBuilder().setCustomId(`pnl_am:${uid}`).setPlaceholder('Activer ou désactiver');
    for (const [key, label] of AM_KEYS) {
      menu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`${label} · ${onOff(a[key])}`).setValue(key));
    }
    return [new ActionRowBuilder().addComponents(menu), backRow(uid)];
  }
  if (view === 'logs') {
    const l = logs.getConfig(guild.id);
    const menu = new StringSelectMenuBuilder().setCustomId(`pnl_logev:${uid}`).setPlaceholder('Basculer un événement');
    for (const [key, label] of LOG_EVENTS) {
      menu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`${label} · ${onOff(l.events[key])}`).setValue(key));
    }
    return [new ActionRowBuilder().addComponents(menu), backRow(uid)];
  }
  return [backRow(uid)];
}

function detailBody(guild, view) {
  const gid = guild.id;
  switch (view) {
    case 'welcome': {
      const j = store.peek(gid, 'join') || {};
      const kind = j.msg?.type === 'embed' ? 'Embed' : j.msg?.type === 'normal' ? 'Texte' : 'Aucun';
      return `**Statut :** ${onOff(j.enabled)}\n**Salon :** ${channelOrNone(j.channelId)}\n**Message :** ${kind} · **MP :** ${onOff(j.dmEnabled)}`;
    }
    case 'leave': {
      const l = leaveCfg(gid);
      return `**Statut :** ${onOff(l.enabled)}\n**Salon :** ${channelOrNone(l.channelId)}\n**Message :** ${clip(l.message, 70)}`;
    }
    case 'soutien': {
      const s = store.peek(gid, 'soutien') || {};
      return `**Statut Discord :** ${onOff(s.statusEnabled)} · **Tag :** ${onOff(s.tagEnabled)}\n**Rôle statut :** ${roleOrNone(s.statusRole)} · **Rôle tag :** ${roleOrNone(s.tagRole)}\n**Messages :** ${(s.messages || []).length}`;
    }
    case 'honeypot': {
      const h = store.peek(gid, 'honeypot') || {};
      return `**Statut :** ${onOff(h.enabled)}\n**Salon piège :** ${channelOrNone(h.trapChannelId)}\n**Sanction :** ${SANCTIONS[h.sanction] || 'Bannissement'}\n**Logs :** ${channelOrNone(h.logChannelId)}`;
    }
    case 'container':
      return '';
    case 'ghostping': {
      const list = ghostping.channels(gid);
      return `**Salons :** ${list.length ? list.map(id => `<#${id}>`).join(' ') : 'Aucun'}`;
    }
    case 'automod': {
      const a = automod.settings(gid);
      const active = AM_KEYS.filter(([key]) => a[key]).map(([, label]) => label);
      const th = a.thresholds;
      return `**Actifs :** ${active.length ? active.join(', ') : 'Aucun'}\n**Mots interdits :** ${a.badwords.length}\n**Seuils :** ${th.spamCount} msg/${Math.round(th.spamWindowMs / 1000)}s · ${th.capsPercent}% · ${th.mentionUsers} mentions`;
    }
    case 'thresholds': {
      const th = automod.settings(gid).thresholds;
      return `**Spam :** ${th.spamCount} messages / ${Math.round(th.spamWindowMs / 1000)}s\n**Majuscules :** ${th.capsMin} lettres · ${th.capsPercent}%\n**Mentions :** ${th.mentionUsers} membres · ${th.mentionRoles} rôles`;
    }
    case 'exempt': {
      const a = automod.settings(gid);
      return `**Rôles :** ${a.exemptRoles.length ? a.exemptRoles.map(id => `<@&${id}>`).join(' ') : 'Aucun'}\n**Salons :** ${a.exemptChannels.length ? a.exemptChannels.map(id => `<#${id}>`).join(' ') : 'Aucun'}`;
    }
    case 'badwords': {
      const words = automod.settings(gid).badwords;
      return `**Mots interdits (${words.length}) :** ${words.length ? clip(words.slice(0, 25).map(w => `\`${w}\``).join(' '), 180) : 'Aucun'}`;
    }
    case 'logs': {
      const l = logs.getConfig(gid);
      return `**Salon :** ${channelOrNone(l.channelId)}\n**Événements :** ${LOG_EVENTS.filter(([k]) => l.events[k]).map(([, label]) => label).join(', ') || 'Aucun'}`;
    }
    case 'autoresponder':
      return `**Déclencheurs :** ${autoresponder.triggers(gid).length}`;
    case 'sticky': {
      const list = sticky.channels(gid);
      return `**Salons :** ${Object.keys(list).length ? Object.keys(list).map(id => `<#${id}>`).join(' ') : 'Aucun'}`;
    }
    case 'tickets': {
      const t = tickets.config(gid);
      return `**Statut :** ${onOff(t.enabled)} · **Ouverts :** ${Object.keys(t.open).length}\n**Catégorie :** ${channelOrNone(t.categoryId)}\n**Staff :** ${t.staffRoles.length ? t.staffRoles.map(id => `<@&${id}>`).join(' ') : 'Aucun'} · **Logs :** ${channelOrNone(t.logChannelId)}`;
    }
    case 'verify': {
      const v = verify.config(gid);
      return `**Statut :** ${onOff(v.enabled)}\n**Rôle :** ${roleOrNone(v.roleId)}`;
    }
    case 'reactionroles':
      return `**Rôles configurés :** ${reactionroles.entries(gid).length}`;
    case 'suggestions': {
      const s = suggestions.config(gid);
      return `**Statut :** ${onOff(s.enabled)}\n**Salon :** ${channelOrNone(s.channelId)}\n**Suggestions :** ${s.items.length}`;
    }
    case 'invites': {
      const i = invites.config(gid);
      return `**Suivi :** ${onOff(i.enabled)}\n**Logs :** ${channelOrNone(i.logChannelId)}`;
    }
    case 'autorole': {
      const ids = roleList(gid, 'autorole');
      return `**Rôles :** ${ids.length ? ids.map(id => `<@&${id}>`).join(' ') : 'Aucun'}`;
    }
    case 'modrole': {
      const ids = roleList(gid, 'modroles');
      return `**Rôles :** ${ids.length ? ids.map(id => `<@&${id}>`).join(' ') : 'Aucun'}`;
    }
    case 'muterole': {
      const id = store.peek(gid, 'muterole')?.roleId;
      return `**Rôle :** ${roleOrNone(id)}`;
    }
    default: return null;
  }
}

function summary(guild, view) {
  const gid = guild.id;
  switch (view) {
    case 'welcome': return onOff(store.peek(gid, 'join')?.enabled);
    case 'leave': return onOff(leaveCfg(gid).enabled);
    case 'soutien': {
      const s = store.peek(gid, 'soutien') || {};
      if (!s.statusEnabled && !s.tagEnabled) return 'Désactivé';
      return [s.statusEnabled ? 'Statut' : null, s.tagEnabled ? 'Tag' : null].filter(Boolean).join(' + ');
    }
    case 'honeypot': return onOff(store.peek(gid, 'honeypot')?.enabled);
    case 'container': return 'Disponible';
    case 'ghostping': return `${ghostping.channels(gid).length} salon(s)`;
    case 'automod': {
      const a = automod.settings(gid);
      return `${AM_KEYS.filter(([key]) => a[key]).length}/5 actifs`;
    }
    case 'thresholds': {
      const th = automod.settings(gid).thresholds;
      return `${th.spamCount} msg/${Math.round(th.spamWindowMs / 1000)}s`;
    }
    case 'exempt': {
      const a = automod.settings(gid);
      return `${a.exemptRoles.length} rôle(s), ${a.exemptChannels.length} salon(s)`;
    }
    case 'badwords': return `${automod.settings(gid).badwords.length} mot(s)`;
    case 'logs': return channelOrNone(logs.getConfig(gid).channelId);
    case 'autoresponder': return `${autoresponder.triggers(gid).length} déclencheur(s)`;
    case 'sticky': return `${Object.keys(sticky.channels(gid)).length} salon(s)`;
    case 'tickets': {
      const t = tickets.config(gid);
      return `${onOff(t.enabled)} · ${Object.keys(t.open).length} ouvert(s)`;
    }
    case 'verify': return onOff(verify.config(gid).enabled);
    case 'reactionroles': return `${reactionroles.entries(gid).length} rôle(s)`;
    case 'suggestions': {
      const s = suggestions.config(gid);
      return `${onOff(s.enabled)} · ${s.items.length}`;
    }
    case 'invites': return onOff(invites.config(gid).enabled);
    case 'autorole': return `${roleList(gid, 'autorole').length} rôle(s)`;
    case 'modrole': return `${roleList(gid, 'modroles').length} rôle(s)`;
    case 'muterole': return roleOrNone(store.peek(gid, 'muterole')?.roleId);
    default: return '';
  }
}

function activeCount(guild) {
  const gid = guild.id;
  const a = automod.settings(gid);
  return [
    store.peek(gid, 'join')?.enabled,
    leaveCfg(gid).enabled,
    store.peek(gid, 'soutien')?.statusEnabled || store.peek(gid, 'soutien')?.tagEnabled,
    store.peek(gid, 'honeypot')?.enabled,
    tickets.config(gid).enabled,
    verify.config(gid).enabled,
    suggestions.config(gid).enabled,
    invites.config(gid).enabled,
    reactionroles.entries(gid).length > 0,
    autoresponder.triggers(gid).length > 0,
    Object.keys(sticky.channels(gid)).length > 0,
    AM_KEYS.some(([key]) => a[key]),
    logs.getConfig(gid).channelId,
    ghostping.channels(gid).length > 0,
    roleList(gid, 'autorole').length > 0,
    roleList(gid, 'modroles').length > 0,
    store.peek(gid, 'muterole')?.roleId
  ].filter(Boolean).length;
}

function renderHome(guild, uid) {
  const gid = guild.id;
  const statuses = MODULE_VIEWS.map(view => `**${VIEWS[view]}** · ${summary(guild, view)}`).join('\n');
  const body = [
    'Configure les modules du serveur ci-dessous.',
    `-# Préfixe : \`${settings.getPrefix(gid)}\` · ${activeCount(guild)}/${MODULE_VIEWS.length} modules actifs · ${guild.memberCount} membres`,
    '',
    statuses
  ].join('\n');
  return payload({
    title: 'Panneau de gestion',
    body,
    color: COLORS.gray,
    rows: [moduleSelect(uid)],
    footer: FOOTER
  });
}

function renderView(guild, view, uid) {
  if (!view || view === 'home') return renderHome(guild, uid);
  const detail = detailBody(guild, view);
  if (detail === null) return renderHome(guild, uid);
  const body = detail ? `${DESCS[view]}\n\n${detail}` : DESCS[view];
  return payload({
    title: VIEWS[view],
    body,
    color: COLORS.gray,
    rows: controlRows(guild, uid, view),
    footer: FOOTER
  });
}

function canPanel(interaction) {
  const user = interaction.user;
  const member = interaction.member;
  if (settings.isOwner(user) || settings.isBuyer(user)) return true;
  if (interaction.guild?.ownerId && interaction.guild.ownerId === user.id) return true;
  return !!member?.permissions?.has(P.Administrator) || !!member?.permissions?.has(P.ManageGuild);
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('pnl_')) return false;
  const [action, uid, arg] = cid.split(':');
  if (!canPanel(interaction)) {
    await interaction.reply(payload({ title: 'Accès refusé', body: "Tu n'as pas la permission d'utiliser ce panneau.", color: COLORS.gray, ephemeral: true }));
    return true;
  }
  if (action === 'pnl_nav') {
    if (interaction.user.id !== uid) {
      await interaction.reply(payload({ title: 'Accès refusé', body: "Ce panneau ne t'appartient pas, lance la commande toi-même.", color: COLORS.gray, ephemeral: true }));
      return true;
    }
    await interaction.update(renderView(interaction.guild, interaction.values?.[0], uid));
    return true;
  }
  if (action === 'pnl_cat') {
    if (interaction.user.id !== uid) {
      await interaction.reply(payload({ title: 'Accès refusé', body: "Ce panneau ne t'appartient pas, lance la commande toi-même.", color: COLORS.gray, ephemeral: true }));
      return true;
    }
    await interaction.update(renderHome(interaction.guild, uid));
    return true;
  }
  const admin = interaction.guild?.ownerId === interaction.user.id || interaction.member?.permissions?.has(P.Administrator) || interaction.member?.permissions?.has(P.ManageGuild);
  if (interaction.user.id !== uid && !admin) {
    await interaction.reply(payload({ title: 'Accès refusé', body: "Ce panneau ne t'appartient pas, lance la commande toi-même.", color: COLORS.gray, ephemeral: true }));
    return true;
  }
  if (action === 'pnl_back') { await interaction.update(renderHome(interaction.guild, uid)); return true; }
  if (action === 'pnl_refresh') { await interaction.update(renderView(interaction.guild, arg || 'home', uid)); return true; }
  if (action === 'pnl_close') {
    await interaction.deferUpdate().catch(() => {});
    await interaction.message.delete().catch(() => {});
    return true;
  }
  if (action === 'pnl_open') {
    if (arg === 'welcome') await require('./joinsettings').openInteraction(interaction);
    else if (arg === 'soutien') await require('./soutien').openInteraction(interaction);
    else if (arg === 'honeypot') await require('./honeypot').openInteraction(interaction);
    else if (arg === 'container') await require('./container').openBuilderInteraction(interaction);
    return true;
  }
  if (action === 'pnl_toggle' && TOGGLES.includes(arg)) {
    const gid = interaction.guild.id;
    let error = null;
    if (arg === 'leave') {
      const cur = leaveCfg(gid);
      if (!cur.enabled && !cur.channelId) error = 'Choisis un salon : +setleave #salon';
      else store.set(gid, 'leave', { ...cur, enabled: !cur.enabled });
    } else if (arg === 'tickets') {
      const cur = tickets.config(gid);
      if (!cur.enabled && !cur.categoryId) error = 'Choisis une catégorie : +ticketconfig categorie #cat';
      else tickets.setConfig(gid, { enabled: !cur.enabled });
    } else if (arg === 'verify') {
      const cur = verify.config(gid);
      if (!cur.enabled && !cur.roleId) error = 'Choisis un rôle : +verifyrole @role';
      else verify.setConfig(gid, { enabled: !cur.enabled });
    } else if (arg === 'suggestions') {
      const cur = suggestions.config(gid);
      if (!cur.enabled && !cur.channelId) error = 'Choisis un salon : +suggestionconfig #salon';
      else suggestions.setConfig(gid, { enabled: !cur.enabled });
    } else if (arg === 'invites') {
      invites.setConfig(gid, { enabled: !invites.config(gid).enabled });
    }
    if (error) {
      await interaction.reply(payload({ title: 'Gestion', body: error, color: COLORS.gray, ephemeral: true }));
      return true;
    }
    await interaction.update(renderView(interaction.guild, arg, uid));
    return true;
  }
  if (action === 'pnl_am') {
    const key = interaction.values?.[0];
    if (!AM_KEYS.some(([k]) => k === key)) return true;
    const s = automod.settings(interaction.guild.id);
    s[key] = !s[key];
    store.set(interaction.guild.id, automod.KEY, s);
    await interaction.update(renderView(interaction.guild, 'automod', uid));
    return true;
  }
  if (action === 'pnl_logev') {
    const key = interaction.values?.[0];
    if (!LOG_EVENTS.some(([k]) => k === key)) return true;
    const l = logs.getConfig(interaction.guild.id);
    logs.setConfig(interaction.guild.id, { events: { [key]: !l.events[key] } });
    await interaction.update(renderView(interaction.guild, 'logs', uid));
    return true;
  }
  return false;
}

module.exports = { VIEWS, DESCS, renderHome, renderView, onInteraction, canPanel };
