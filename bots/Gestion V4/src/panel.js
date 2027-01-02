const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');
const settings = require('./settings');
const { payload, COLORS } = require('./core');
const { fiche, menu, btn, buttons, clean } = require('./kit');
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
  welcome: 'Arrivées',
  leave: 'Départs',
  soutien: 'Soutien',
  honeypot: 'Salon piège',
  container: 'Container',
  ghostping: 'Ghostping',
  automod: 'Modération automatique',
  thresholds: 'Seuils',
  exempt: 'Exemptions',
  badwords: 'Mots interdits',
  logs: 'Logs',
  autoresponder: 'Réponses automatiques',
  sticky: 'Messages collés',
  tickets: 'Tickets',
  verify: 'Vérification',
  reactionroles: 'Rôles par réaction',
  suggestions: 'Suggestions',
  invites: 'Invitations',
  autorole: 'Rôles à l’arrivée',
  modrole: 'Rôles de modération',
  muterole: 'Rôle muet'
};

const GROUPS = {
  salons: { label: 'Salons', views: ['welcome', 'leave', 'logs', 'sticky', 'autoresponder', 'ghostping', 'honeypot'] },
  auto: { label: 'Automatisation', views: ['automod', 'thresholds', 'exempt', 'badwords', 'autorole', 'modrole', 'muterole'] },
  community: { label: 'Communauté', views: ['tickets', 'soutien', 'verify', 'reactionroles', 'suggestions', 'invites', 'container'] }
};
const MODULE_VIEWS = Object.keys(VIEWS).filter(view => view !== 'home');
const TOGGLES = ['leave', 'verify', 'suggestions', 'invites'];
const OPENABLE = ['welcome', 'soutien', 'honeypot', 'container'];
const AM_KEYS = [['antilink', 'Antilien'], ['antiinvite', 'Anti-invite'], ['antispam', 'Antispam'], ['anticaps', 'Anticaps'], ['antimention', 'Antimention']];
const LOG_EVENTS = [['messages', 'Messages'], ['moderation', 'Modération'], ['members', 'Membres']];
const AM_HINTS = { antilink: 'Supprime les liens', antiinvite: 'Supprime les invitations Discord', antispam: 'Arrête les messages répétés', anticaps: 'Limite les messages en majuscules', antimention: 'Limite les mentions en masse' };
const LOG_HINTS = { messages: 'Messages modifiés et supprimés', moderation: 'Sanctions', members: 'Arrivées et départs' };
const SANCTIONS = { ban: 'Bannissement', kick: 'Expulsion', mute: 'Exclusion 24h' };
const FOOTER = '© Glow Bots';
// Les commandes qui règlent ce qui n’a pas de bouton ici.
const COMMANDS = {
  ghostping: ['ghostping add', 'ghostping remove'],
  thresholds: ['automodseuils'],
  exempt: ['automodexempt'],
  badwords: ['badwordadd', 'badwordremove'],
  autoresponder: ['autoresponderadd', 'autoresponderremove'],
  sticky: ['stickyadd', 'stickyremove'],
  reactionroles: ['reactionroleadd', 'reactionroleremove'],
  autorole: ['autorole'],
  modrole: ['modroleadd', 'modroleremove'],
  muterole: ['setmuterole'],
  logs: ['setlogs'],
  leave: ['setleave'],
  verify: ['verifyrole', 'verifypanel'],
  suggestions: ['suggestionconfig'],
  invites: ['invitesconfig'],
};

const onOff = v => (v ? 'activé' : 'désactivé');
const channelOrNone = id => (id ? `<#${id}>` : '*à choisir*');
const roleOrNone = id => (id ? `<@&${id}>` : '*à choisir*');
const mentions = (ids, f) => (ids.length ? ids.slice(0, 15).map(f).join(' ') + (ids.length > 15 ? ` et ${ids.length - 15} de plus` : '') : '*aucun*');
const clip = (s, n = 80) => {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  return str.length > n ? str.slice(0, n - 1) + '…' : str;
};
const roleList = (guildId, key) => {
  const roles = store.peek(guildId, key)?.roles;
  return Array.isArray(roles) ? roles : [];
};
const leaveCfg = guildId => ({ ...leave.DEFAULTS, ...(store.peek(guildId, 'leave') || {}) });

function toggleState(guild, view) {
  const gid = guild.id;
  if (view === 'leave') return leaveCfg(gid).enabled;
  if (view === 'verify') return verify.config(gid).enabled;
  if (view === 'suggestions') return suggestions.config(gid).enabled;
  if (view === 'invites') return invites.config(gid).enabled;
  return false;
}

function controlRows(guild, uid, view) {
  if (OPENABLE.includes(view) || view === 'tickets') return [buttons(btn(`pnl_open:${uid}:${view}`, 'Régler'))];
  if (TOGGLES.includes(view)) return [buttons(btn(`pnl_toggle:${uid}:${view}`, toggleState(guild, view) ? 'Désactiver' : 'Activer'))];
  if (view === 'automod') {
    const a = automod.settings(guild.id);
    return [menu(`pnl_amset:${uid}`, 'Ce qui est allumé', AM_KEYS.map(([k, l]) => [k, l, AM_HINTS[k]]), AM_KEYS.filter(([k]) => a[k]).map(([k]) => k), { min: 0, max: AM_KEYS.length })];
  }
  if (view === 'logs') {
    const l = logs.getConfig(guild.id);
    return [menu(`pnl_logset:${uid}`, 'Ce qui est allumé', LOG_EVENTS.map(([k, name]) => [k, name, LOG_HINTS[k]]), LOG_EVENTS.filter(([k]) => l.events[k]).map(([k]) => k), { min: 0, max: LOG_EVENTS.length })];
  }
  return [];
}

function detailBody(guild, view) {
  const gid = guild.id;
  switch (view) {
    case 'welcome': {
      const j = store.peek(gid, 'join') || {};
      const kind = j.msg?.type === 'embed' ? 'encadré' : j.msg?.type === 'normal' ? 'texte' : '*à remplir*';
      return `**État :** ${onOff(j.enabled)}\n**Salon :** ${channelOrNone(j.channelId)}\n**Message :** ${kind}\n**Message privé :** ${onOff(j.dmEnabled)}`;
    }
    case 'leave': {
      const l = leaveCfg(gid);
      return `**État :** ${onOff(l.enabled)}\n**Salon :** ${channelOrNone(l.channelId)}\n**Message :** ${clean(clip(l.message, 70))}`;
    }
    case 'soutien': {
      const s = store.peek(gid, 'soutien') || {};
      return `**Statut Discord :** ${onOff(s.statusEnabled)}\n**Rôle donné :** ${roleOrNone(s.statusRole)}\n**Textes acceptés :** ${(s.messages || []).length}\n**Tag du serveur :** ${onOff(s.tagEnabled)}\n**Rôle du tag :** ${roleOrNone(s.tagRole)}`;
    }
    case 'honeypot': {
      const h = store.peek(gid, 'honeypot') || {};
      return `**État :** ${onOff(h.enabled)}\n**Salon piège :** ${channelOrNone(h.trapChannelId)}\n**Sanction :** ${SANCTIONS[h.sanction] || 'Bannissement'}\n**Logs :** ${channelOrNone(h.logChannelId)}`;
    }
    case 'container':
      return 'Fabrique un message et envoie-le dans un salon.';
    case 'ghostping': {
      const list = ghostping.channels(gid);
      return `**Salons :** ${mentions(list, id => `<#${id}>`)}`;
    }
    case 'automod': {
      const a = automod.settings(gid);
      const active = AM_KEYS.filter(([key]) => a[key]).map(([, label]) => label);
      const th = a.thresholds;
      return `**Allumé :** ${active.length ? active.join(', ') : '*rien*'}\n**Mots interdits :** ${a.badwords.length}`;
    }
    case 'thresholds': {
      const th = automod.settings(gid).thresholds;
      return `**Messages répétés :** ${th.spamCount} en ${Math.round(th.spamWindowMs / 1000)} s\n**Majuscules :** ${th.capsPercent} %, à partir de ${th.capsMin} lettres\n**Mentions :** ${th.mentionUsers} membres ou ${th.mentionRoles} rôles`;
    }
    case 'exempt': {
      const a = automod.settings(gid);
      return `**Rôles :** ${mentions(a.exemptRoles, id => `<@&${id}>`)}\n**Salons :** ${mentions(a.exemptChannels, id => `<#${id}>`)}`;
    }
    case 'badwords': {
      const words = automod.settings(gid).badwords;
      return `**Mots interdits (${words.length}) :** ${words.length ? clip(words.slice(0, 25).map(w => `\`${String(w).replace(/`/g, '')}\``).join(' '), 300) : '*aucun*'}`;
    }
    case 'logs': {
      const l = logs.getConfig(gid);
      return `**Salon :** ${channelOrNone(l.channelId)}\n**Événements :** ${LOG_EVENTS.filter(([k]) => l.events[k]).map(([, label]) => label).join(', ') || '*aucun*'}`;
    }
    case 'autoresponder':
      return `**Déclencheurs :** ${autoresponder.triggers(gid).length}`;
    case 'sticky': {
      const list = sticky.channels(gid);
      return `**Salons :** ${mentions(Object.keys(list), id => `<#${id}>`)}`;
    }
    case 'tickets': {
      const d = ticketdata.peek(gid) || {};
      const open = Object.values(d.tickets || {}).filter(t => !t.closed).length;
      return `**Types de ticket :** ${(d.options || []).length}\n**Tickets ouverts :** ${open}\n**Panneau :** ${d.panel?.sent ? 'envoyé' : 'pas encore envoyé'}\n**Catégorie par défaut :** ${channelOrNone(d.settings?.defaultCategory)}`;
    }
    case 'verify': {
      const v = verify.config(gid);
      return `**État :** ${onOff(v.enabled)}\n**Rôle :** ${roleOrNone(v.roleId)}`;
    }
    case 'reactionroles':
      return `**Rôles réglés :** ${reactionroles.entries(gid).length}`;
    case 'suggestions': {
      const s = suggestions.config(gid);
      return `**État :** ${onOff(s.enabled)}\n**Salon :** ${channelOrNone(s.channelId)}\n**Suggestions :** ${s.items.length}`;
    }
    case 'invites': {
      const i = invites.config(gid);
      return `**Suivi :** ${onOff(i.enabled)}\n**Salon des logs :** ${channelOrNone(i.logChannelId)}`;
    }
    case 'autorole': {
      const ids = roleList(gid, 'autorole');
      return `**Rôles :** ${mentions(ids, id => `<@&${id}>`)}`;
    }
    case 'modrole': {
      const ids = roleList(gid, 'modroles');
      return `**Rôles :** ${mentions(ids, id => `<@&${id}>`)}`;
    }
    case 'muterole': {
      const id = store.peek(gid, 'muterole')?.roleId;
      return `**Rôle :** ${roleOrNone(id)}`;
    }
    default: return null;
  }
}

// L’accueil : chaque partie en une ligne, rangée par famille.
function summary(guild) {
  const gid = guild.id;
  const a = automod.settings(gid);
  const j = store.peek(gid, 'join') || {};
  const l = leaveCfg(gid);
  const sou = store.peek(gid, 'soutien') || {};
  const hp = store.peek(gid, 'honeypot') || {};
  const v = verify.config(gid);
  const s = suggestions.config(gid);
  const i = invites.config(gid);
  const log = logs.getConfig(gid);
  const th = a.thresholds;
  const avec = (on, id) => (on ? `activé${id ? `, <#${id}>` : ''}` : 'désactivé');
  const combien = (n, one, many = `${one}s`) => (n ? `${n} ${n > 1 ? many : one}` : '*aucun*');
  return {
    welcome: avec(j.enabled, j.channelId),
    leave: avec(l.enabled, l.channelId),
    logs: log.channelId ? `<#${log.channelId}>` : '*à choisir*',
    sticky: combien(Object.keys(sticky.channels(gid)).length, 'salon'),
    autoresponder: combien(autoresponder.triggers(gid).length, 'réponse'),
    ghostping: combien(ghostping.channels(gid).length, 'salon'),
    honeypot: avec(hp.enabled, hp.trapChannelId),
    automod: `${AM_KEYS.filter(([k]) => a[k]).length} sur ${AM_KEYS.length} allumés`,
    thresholds: `${th.spamCount} messages en ${Math.round(th.spamWindowMs / 1000)} s`,
    exempt: combien(a.exemptRoles.length + a.exemptChannels.length, 'exemption'),
    badwords: combien(a.badwords.length, 'mot'),
    autorole: combien(roleList(gid, 'autorole').length, 'rôle'),
    modrole: combien(roleList(gid, 'modroles').length, 'rôle'),
    muterole: roleOrNone(store.peek(gid, 'muterole')?.roleId),
    tickets: combien(ticketdata.peek(gid)?.options?.length || 0, 'type'),
    soutien: onOff(sou.statusEnabled || sou.tagEnabled),
    verify: onOff(v.enabled),
    reactionroles: combien(reactionroles.entries(gid).length, 'rôle'),
    suggestions: avec(s.enabled, s.channelId),
    invites: onOff(i.enabled),
    container: 'à la demande',
  };
}

function renderHome(guild, uid) {
  const etat = summary(guild);
  return fiche({
    title: 'Configuration', sub: `Préfixe : \`${settings.getPrefix(guild.id)}\``,
    parts: Object.values(GROUPS).map(g => `**${g.label}**\n${g.views.map(view => `**${VIEWS[view]} :** ${etat[view]}`).join('\n')}`),
    rows: [menu(`pnl_nav:${uid}`, 'Choisis ce que tu veux régler', MODULE_VIEWS.map(view => [view, VIEWS[view]]))],
    foot: FOOTER,
  });
}

function renderView(guild, view, uid) {
  if (!view || view === 'home') return renderHome(guild, uid);
  const detail = detailBody(guild, view);
  if (detail === null) return renderHome(guild, uid);
  const aide = COMMANDS[view] && `-# Commandes : ${COMMANDS[view].map(c => `\`${settings.getPrefix(guild.id)}${c}\``).join(', ')}`;
  return fiche({
    title: VIEWS[view], side: btn(`pnl_back:${uid}`, 'Retour'),
    parts: [detail, aide],
    rows: controlRows(guild, uid, view),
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
  // Le menu « Catégorie » des anciens panneaux ouverts ramène à l’accueil.
  if (action === 'pnl_cat') {
    if (interaction.user.id !== uid) {
      await interaction.reply(payload({ title: 'Accès refusé', body: "Ce panneau ne t'appartient pas, lance la commande toi-même.", color: COLORS.gray, ephemeral: true }));
      return true;
    }
    await interaction.update(renderHome(interaction.guild, uid));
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
  if (action === 'pnl_amset') {
    const s = automod.settings(interaction.guild.id);
    for (const [key] of AM_KEYS) s[key] = interaction.values.includes(key);
    store.set(interaction.guild.id, automod.KEY, s);
    await interaction.update(renderView(interaction.guild, 'automod', uid));
    return true;
  }
  if (action === 'pnl_logset') {
    const events = Object.fromEntries(LOG_EVENTS.map(([key]) => [key, interaction.values.includes(key)]));
    logs.setConfig(interaction.guild.id, { events });
    await interaction.update(renderView(interaction.guild, 'logs', uid));
    return true;
  }
  // Un ancien menu : on réaffiche l’accueil sans rien changer.
  await interaction.update(renderHome(interaction.guild, uid));
  return true;
}

module.exports = { VIEWS, GROUPS, renderHome, renderView, onInteraction, canPanel };
