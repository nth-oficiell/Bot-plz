const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, PermissionFlagsBits: P
} = require('discord.js');
const store = require('./store');
const settings = require('./settings');
const { payload, COLORS, onOff } = require('./core');
const logs = require('./logs');
const tickets = require('./tickets');
const ticketdata = require('./ticketdata');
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

const GROUPS = {
  salons: { label: 'Salons', views: ['welcome', 'leave', 'logs', 'sticky', 'autoresponder', 'ghostping', 'honeypot'] },
  auto: { label: 'Automatisation', views: ['automod', 'thresholds', 'exempt', 'badwords', 'autorole', 'modrole', 'muterole'] },
  community: { label: 'Communauté', views: ['tickets', 'soutien', 'verify', 'reactionroles', 'suggestions', 'invites', 'container'] }
};
const groupOf = view => Object.keys(GROUPS).find(key => GROUPS[key].views.includes(view)) || null;

const MODULE_VIEWS = Object.keys(VIEWS).filter(view => view !== 'home');
const TOGGLES = ['leave', 'verify', 'suggestions', 'invites'];
const OPENABLE = ['welcome', 'soutien', 'honeypot', 'container'];
const AM_KEYS = [['antilink', 'Antilien'], ['antiinvite', 'Anti-invite'], ['antispam', 'Antispam'], ['anticaps', 'Anticaps'], ['antimention', 'Antimention']];
const LOG_EVENTS = [['messages', 'Messages'], ['moderation', 'Modération'], ['members', 'Membres']];
const SANCTIONS = { ban: 'Bannissement', kick: 'Expulsion', mute: 'Exclusion 24h' };
const FOOTER = '© Glow Bots';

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

function categoryMenu(uid, active, home) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`pnl_cat:${uid}`)
    .setPlaceholder('Catégorie')
    .addOptions(
      new StringSelectMenuOptionBuilder().setLabel('Accueil').setValue('home').setDefault(!!home),
      ...Object.entries(GROUPS).map(([key, group]) => new StringSelectMenuOptionBuilder()
        .setLabel(group.label)
        .setValue(key)
        .setDefault(!home && active === key))
    );
  return new ActionRowBuilder().addComponents(menu);
}

function moduleMenu(uid, groupKey, selected) {
  const group = GROUPS[groupKey] || GROUPS.salons;
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`pnl_nav:${uid}`)
    .setPlaceholder(group.label)
    .addOptions(group.views.map(view => new StringSelectMenuOptionBuilder()
      .setLabel(VIEWS[view])
      .setValue(view)
      .setDefault(selected === view)));
  return new ActionRowBuilder().addComponents(menu);
}

function toggleState(guild, view) {
  const gid = guild.id;
  if (view === 'leave') return leaveCfg(gid).enabled;
  if (view === 'verify') return verify.config(gid).enabled;
  if (view === 'suggestions') return suggestions.config(gid).enabled;
  if (view === 'invites') return invites.config(gid).enabled;
  return false;
}

function controlRows(guild, uid, view) {
  if (OPENABLE.includes(view)) {
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pnl_open:${uid}:${view}`).setLabel('Ouvrir').setStyle(ButtonStyle.Primary)
    )];
  }
  if (view === 'tickets') {
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pnl_open:${uid}:tickets`).setLabel('Configurer').setStyle(ButtonStyle.Primary)
    )];
  }
  if (TOGGLES.includes(view)) {
    const on = toggleState(guild, view);
    return [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pnl_toggle:${uid}:${view}`).setLabel(on ? 'Désactiver' : 'Activer').setStyle(on ? ButtonStyle.Danger : ButtonStyle.Success)
    )];
  }
  if (view === 'automod') {
    const a = automod.settings(guild.id);
    const menu = new StringSelectMenuBuilder().setCustomId(`pnl_am:${uid}`).setPlaceholder('Activer ou désactiver');
    for (const [key, label] of AM_KEYS) {
      menu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`${label} · ${onOff(a[key])}`).setValue(key));
    }
    return [new ActionRowBuilder().addComponents(menu)];
  }
  if (view === 'logs') {
    const l = logs.getConfig(guild.id);
    const menu = new StringSelectMenuBuilder().setCustomId(`pnl_logev:${uid}`).setPlaceholder('Basculer un événement');
    for (const [key, label] of LOG_EVENTS) {
      menu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`${label} · ${onOff(l.events[key])}`).setValue(key));
    }
    return [new ActionRowBuilder().addComponents(menu)];
  }
  return [];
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
      const d = ticketdata.peek(gid) || {};
      const open = Object.values(d.tickets || {}).filter(t => !t.closed).length;
      return `**Options :** ${(d.options || []).length} · **Tickets ouverts :** ${open}\n**Panel :** ${d.panel?.sent ? 'Envoyé' : 'Non envoyé'}\n**Catégorie par défaut :** ${channelOrNone(d.settings?.defaultCategory)}`;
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

// Calcule le nombre de modules actifs a partir des valeurs deja lues (evite de relire le stockage).
function activeCount(guild, pre = {}) {
  const gid = guild.id;
  const a = pre.a || automod.settings(gid);
  const j = pre.j || store.peek(gid, 'join') || {};
  const l = pre.l || leaveCfg(gid);
  const sou = pre.sou || store.peek(gid, 'soutien') || {};
  const hp = pre.hp || store.peek(gid, 'honeypot') || {};
  const v = pre.v || verify.config(gid);
  const s = pre.s || suggestions.config(gid);
  const i = pre.i || invites.config(gid);
  const log = pre.log || logs.getConfig(gid);
  const gp = pre.gp ?? ghostping.channels(gid).length;
  const ticketsSet = pre.ticketsSet ?? ((ticketdata.peek(gid)?.options?.length || 0) > 0);
  return [
    j.enabled,
    l.enabled,
    sou.statusEnabled || sou.tagEnabled,
    hp.enabled,
    ticketsSet,
    v.enabled,
    s.enabled,
    i.enabled,
    reactionroles.entries(gid).length > 0,
    autoresponder.triggers(gid).length > 0,
    Object.keys(sticky.channels(gid)).length > 0,
    AM_KEYS.some(([key]) => a[key]),
    log.channelId,
    gp > 0,
    roleList(gid, 'autorole').length > 0,
    roleList(gid, 'modroles').length > 0,
    store.peek(gid, 'muterole')?.roleId
  ].filter(Boolean).length;
}

function renderHome(guild, uid) {
  const gid = guild.id;
  const a = automod.settings(gid);
  const j = store.peek(gid, 'join') || {};
  const l = leaveCfg(gid);
  const s = suggestions.config(gid);
  const v = verify.config(gid);
  const i = invites.config(gid);
  const hp = store.peek(gid, 'honeypot') || {};
  const sou = store.peek(gid, 'soutien') || {};
  const log = logs.getConfig(gid);
  const gp = ghostping.channels(gid).length;
  const ticketsSet = (ticketdata.peek(gid)?.options?.length || 0) > 0;
  const active = activeCount(guild, { a, j, l, sou, hp, v, s, i, log, gp, ticketsSet });
  const body = [
    `**Préfixe :** \`${settings.getPrefix(gid)}\` · **Modules actifs :** ${active}/${MODULE_VIEWS.length}`,
    `**Bienvenue :** ${onOff(j.enabled)} · **Départ :** ${onOff(l.enabled)} · **Logs :** ${channelOrNone(log.channelId)}`,
    `**Tickets :** ${ticketsSet ? 'Configuré' : 'Désactivé'} · **Vérification :** ${onOff(v.enabled)} · **Suggestions :** ${onOff(s.enabled)}`,
    `**Automod :** ${AM_KEYS.filter(([key]) => a[key]).length}/5 · **Honeypot :** ${onOff(hp.enabled)} · **Soutien :** ${onOff(sou.statusEnabled || sou.tagEnabled)}`,
    `**Invitations :** ${onOff(i.enabled)} · **Ghostping :** ${gp ? `${gp} salon(s)` : 'Aucun'}`
  ].join('\n');
  return payload({
    title: 'Configuration',
    body,
    color: COLORS.gray,
    rows: [categoryMenu(uid, null, true), moduleMenu(uid, 'salons', null)],
    footer: FOOTER
  });
}

function renderCategory(guild, uid, key) {
  if (!GROUPS[key]) return renderHome(guild, uid);
  return payload({
    title: GROUPS[key].label,
    color: COLORS.gray,
    rows: [categoryMenu(uid, key, false), moduleMenu(uid, key, null)],
    footer: FOOTER
  });
}

function renderView(guild, view, uid) {
  if (!view || view === 'home') return renderHome(guild, uid);
  const detail = detailBody(guild, view);
  if (detail === null) return renderHome(guild, uid);
  const group = groupOf(view) || 'salons';
  return payload({
    title: VIEWS[view],
    body: detail || undefined,
    color: COLORS.gray,
    rows: [categoryMenu(uid, group, false), moduleMenu(uid, group, view), ...controlRows(guild, uid, view)],
    footer: FOOTER
  });
}

function canPanel(interaction) {
  const user = interaction.user;
  const member = interaction.member;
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
    const choice = interaction.values?.[0];
    if (!choice || choice === 'home') await interaction.update(renderHome(interaction.guild, uid));
    else await interaction.update(renderCategory(interaction.guild, uid, choice));
    return true;
  }
  const admin = !!interaction.member?.permissions?.has(P.Administrator) || !!interaction.member?.permissions?.has(P.ManageGuild);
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
    // Memes permissions que les commandes : panneaux avances = Administrateur, tickets = Gerer les salons.
    const perms = interaction.member?.permissions;
    const isAdmin = !!perms?.has(P.Administrator);
    if (arg === 'tickets') {
      if (!isAdmin && !perms?.has(P.ManageChannels)) {
        await interaction.reply(payload({ title: 'Accès refusé', body: "Il faut la permission Gérer les salons pour configurer les tickets.", color: COLORS.gray, ephemeral: true }));
        return true;
      }
      await tickets.openInteraction(interaction);
    } else if (arg === 'welcome' || arg === 'soutien' || arg === 'honeypot' || arg === 'container') {
      if (!isAdmin) {
        await interaction.reply(payload({ title: 'Accès refusé', body: "Il faut la permission Administrateur pour ouvrir ce panneau.", color: COLORS.gray, ephemeral: true }));
        return true;
      }
      if (arg === 'welcome') await require('./joinsettings').openInteraction(interaction);
      else if (arg === 'soutien') await require('./soutien').openInteraction(interaction);
      else if (arg === 'honeypot') await require('./honeypot').openInteraction(interaction);
      else await require('./container').openBuilderInteraction(interaction);
    }
    return true;
  }
  if (action === 'pnl_toggle' && TOGGLES.includes(arg)) {
    const gid = interaction.guild.id;
    let error = null;
    if (arg === 'leave') {
      const cur = leaveCfg(gid);
      if (!cur.enabled && !cur.channelId) error = 'Choisis un salon : +setleave #salon';
      else store.set(gid, 'leave', { ...cur, enabled: !cur.enabled });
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

module.exports = { VIEWS, GROUPS, renderHome, renderCategory, renderView, onInteraction, canPanel };
