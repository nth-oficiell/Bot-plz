const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, PermissionFlagsBits: P
} = require('discord.js');
const store = require('./store');
const settings = require('./settings');
const { payload, COLORS } = require('./core');
const logs = require('./logs');
const tickets = require('./tickets');
const verify = require('./verify');
const reactionroles = require('./reactionroles');
const autoresponder = require('./autoresponder');
const sticky = require('./sticky');
const suggestions = require('./suggestions');
const invites = require('./invites');
const automod = require('./automod');

const VIEWS = {
  home: 'Accueil',
  welcome: 'Bienvenue',
  soutien: 'Soutien',
  honeypot: 'Honeypot',
  container: 'Constructeur de container',
  automod: 'Automod',
  logs: 'Logs',
  tickets: 'Tickets',
  verify: 'Vérification',
  reactionroles: 'Rôles par réaction',
  autoresponder: 'Réponses automatiques',
  sticky: 'Messages sticky',
  suggestions: 'Suggestions',
  invites: 'Invitations'
};

const VIEW_META = {
  home: { emoji: '🏠', desc: 'Vue d\'ensemble de tous les modules' },
  welcome: { emoji: '👋', desc: 'Message de bienvenue et message privé' },
  soutien: { emoji: '🌟', desc: 'Rôle selon le statut Discord ou le tag du serveur' },
  honeypot: { emoji: '🍯', desc: 'Salon piège avec sanction automatique' },
  container: { emoji: '🧱', desc: 'Construire et envoyer des containers Components V2' },
  automod: { emoji: '🤖', desc: 'Antilien, anti-invite, antispam, anticaps, mots interdits' },
  logs: { emoji: '📝', desc: 'Salon des logs et événements enregistrés' },
  tickets: { emoji: '🎫', desc: 'Panneau et configuration des tickets' },
  verify: { emoji: '✅', desc: 'Bouton de vérification et rôle à attribuer' },
  reactionroles: { emoji: '🎯', desc: 'Rôles à obtenir en réagissant aux messages' },
  autoresponder: { emoji: '💬', desc: 'Réponses automatiques aux déclencheurs' },
  sticky: { emoji: '📌', desc: 'Messages maintenus en bas des salons' },
  suggestions: { emoji: '💡', desc: 'Salon des suggestions et votes' },
  invites: { emoji: '🔗', desc: 'Suivi des invitations et classement' }
};

const on = v => (v ? '✅' : '❌');
const titleOf = view => `${VIEW_META[view]?.emoji || '⚙️'} ${VIEWS[view] || view}`;

function moduleSelect(uid, selected) {
  const menu = new StringSelectMenuBuilder().setCustomId(`pnl_nav:${uid}`).setPlaceholder('Choisir un module');
  for (const [view, label] of Object.entries(VIEWS)) {
    menu.addOptions(new StringSelectMenuOptionBuilder()
      .setLabel(label.slice(0, 100))
      .setValue(view)
      .setDescription((VIEW_META[view]?.desc || '').slice(0, 100))
      .setEmoji(VIEW_META[view]?.emoji || '⚙️')
      .setDefault(view === selected));
  }
  return new ActionRowBuilder().addComponents(menu);
}

function navButtons(uid, view) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pnl_back:${uid}`).setLabel('Retour').setEmoji('↩️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pnl_refresh:${uid}:${view}`).setLabel('Actualiser').setEmoji('🔄').setStyle(ButtonStyle.Secondary)
  );
  if (['welcome', 'soutien', 'honeypot', 'container'].includes(view)) {
    row.addComponents(new ButtonBuilder().setCustomId(`pnl_open:${uid}:${view}`).setLabel('Ouvrir le panneau').setEmoji('⚙️').setStyle(ButtonStyle.Secondary));
  }
  return row;
}

function renderHome(guild, uid) {
  const j = store.peek(guild.id, 'join') || {};
  const s = store.peek(guild.id, 'soutien') || {};
  const h = store.peek(guild.id, 'honeypot') || {};
  const l = logs.getConfig(guild.id);
  const tk = tickets.config(guild.id);
  const vf = verify.config(guild.id);
  const rr = reactionroles.entries(guild.id).length;
  const ar = autoresponder.triggers(guild.id).length;
  const st = Object.keys(sticky.channels(guild.id)).length;
  const sg = suggestions.config(guild.id);
  const inv = invites.config(guild.id);
  const am = store.peek(guild.id, 'automod') || {};
  const mods = ['antilink', 'antiinvite', 'antispam', 'anticaps', 'antimention'].filter(k => am[k]);
  const body = [
    `**Serveur :** ${guild.name} · **Membres :** ${guild.memberCount} · **Préfixe :** \`${settings.getPrefix(guild.id)}\``,
    '',
    `${on(j.enabled)} **Bienvenue** · ${on(store.peek(guild.id, 'leave')?.enabled)} **Départ**`,
    `🌟 **Soutien :** statut ${on(s.statusEnabled)} · tag ${on(s.tagEnabled)}`,
    `🍯 **Honeypot :** ${on(h.enabled)} · 📝 **Logs :** ${l.channelId ? `<#${l.channelId}>` : '❌'}`,
    `🤖 **Automod :** ${mods.length ? mods.join(', ') : 'aucun module actif'}`,
    `🎫 **Tickets :** ${on(tk.enabled)} (${Object.keys(tk.open).length} ouvert(s)) · ✅ **Vérification :** ${on(vf.enabled)}`,
    `🎯 **Réaction rôles :** ${rr} · 💬 **Répondeur auto :** ${ar} · 📌 **Sticky :** ${st}`,
    `💡 **Suggestions :** ${on(sg.enabled)} · 🔗 **Invitations :** ${on(inv.enabled)}`,
    '',
    '-# Choisis un module dans le sélecteur ci-dessous pour voir son état et l\'ouvrir.'
  ].join('\n');
  return payload({
    title: '🛠️ Panneau de gestion',
    body,
    color: COLORS.gray,
    rows: [moduleSelect(uid, 'home'), navButtons(uid, 'home')],
    footer: 'NexStudio • Gestion V4'
  });
}

function detailBody(guild, view) {
  switch (view) {
    case 'welcome': {
      const j = store.peek(guild.id, 'join') || {};
      return { body: `**Statut :** ${on(j.enabled)}\n**Salon :** ${j.channelId ? `<#${j.channelId}>` : 'aucun'}\n**Message :** ${j.msg?.type || 'aucun'}\n**MP :** ${on(j.dmEnabled)}`, open: 'welcome' };
    }
    case 'soutien': {
      const s = store.peek(guild.id, 'soutien') || {};
      return { body: `**Statut :** ${on(s.statusEnabled)}\n**Tag :** ${on(s.tagEnabled)}\n**Rôle statut :** ${s.statusRole ? `<@&${s.statusRole}>` : 'aucun'}\n**Rôle tag :** ${s.tagRole ? `<@&${s.tagRole}>` : 'aucun'}\n**Messages acceptés :** ${(s.messages || []).length}`, open: 'soutien' };
    }
    case 'honeypot': {
      const h = store.peek(guild.id, 'honeypot') || {};
      return { body: `**Statut :** ${on(h.enabled)}\n**Salon piège :** ${h.trapChannelId ? `<#${h.trapChannelId}>` : 'aucun'}\n**Sanction :** ${h.sanction || 'ban'}\n**Logs :** ${h.logChannelId ? `<#${h.logChannelId}>` : 'aucun'}`, open: 'honeypot' };
    }
    case 'container':
      return { body: 'Constructeur de containers Components V2 : sections, boutons liens, séparateurs, textes, images, couleur et copie d\'un container existant.', open: 'container' };
    case 'automod': {
      const a = automod.settings(guild.id);
      return { body: `**Antilien :** ${on(a.antilink)} · **Anti-invite :** ${on(a.antiinvite)}\n**Antispam :** ${on(a.antispam)} · **Anticaps :** ${on(a.anticaps)} · **Antimentions :** ${on(a.antimention)}\n**Mots interdits :** ${a.badwords.length}\n**Seuils :** ${a.thresholds.spamCount} msgs/${Math.round(a.thresholds.spamWindowMs / 1000)}s · caps ${a.thresholds.capsPercent}% · mentions ${a.thresholds.mentionUsers}\n**Exemptions :** ${a.exemptRoles.length} rôle(s), ${a.exemptChannels.length} salon(s)` };
    }
    case 'logs': {
      const l = logs.getConfig(guild.id);
      return { body: `**Salon :** ${l.channelId ? `<#${l.channelId}>` : 'aucun'}\n**Messages :** ${on(l.events.messages)} · **Modération :** ${on(l.events.moderation)} · **Membres :** ${on(l.events.members)}` };
    }
    case 'tickets': {
      const t = tickets.config(guild.id);
      return { body: `**Statut :** ${on(t.enabled)}\n**Catégorie :** ${t.categoryId ? `<#${t.categoryId}>` : 'aucune'}\n**Rôles staff :** ${t.staffRoles.length ? t.staffRoles.map(id => `<@&${id}>`).join(', ') : 'aucun'}\n**Logs :** ${t.logChannelId ? `<#${t.logChannelId}>` : 'aucun'}\n**Ouverts :** ${Object.keys(t.open).length}` };
    }
    case 'verify': {
      const v = verify.config(guild.id);
      return { body: `**Statut :** ${on(v.enabled)}\n**Rôle :** ${v.roleId ? `<@&${v.roleId}>` : 'aucun'}` };
    }
    case 'reactionroles':
      return { body: `**Rôles par réaction configurés :** ${reactionroles.entries(guild.id).length}` };
    case 'autoresponder':
      return { body: `**Déclencheurs configurés :** ${autoresponder.triggers(guild.id).length}` };
    case 'sticky':
      return { body: `**Salons avec sticky :** ${Object.keys(sticky.channels(guild.id)).length}` };
    case 'suggestions': {
      const s = suggestions.config(guild.id);
      return { body: `**Statut :** ${on(s.enabled)}\n**Salon :** ${s.channelId ? `<#${s.channelId}>` : 'aucun'}\n**Suggestions :** ${s.items.length}` };
    }
    case 'invites': {
      const i = invites.config(guild.id);
      return { body: `**Statut :** ${on(i.enabled)}\n**Salon de logs :** ${i.logChannelId ? `<#${i.logChannelId}>` : 'aucun'}` };
    }
    default: return null;
  }
}

function renderView(guild, view, uid) {
  if (!view || view === 'home') return renderHome(guild, uid);
  const info = detailBody(guild, view);
  if (!info) return renderHome(guild, uid);
  return payload({
    title: titleOf(view),
    body: `${info.body}\n\n-# Sélectionne un autre module dans le sélecteur ci-dessous.`,
    color: COLORS.gray,
    rows: [moduleSelect(uid, view), navButtons(uid, view)],
    footer: 'NexStudio • Gestion V4'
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
    await interaction.reply(payload({ title: '❌ Accès refusé', body: "Tu n'as pas la permission d'utiliser ce panneau.", color: COLORS.gray, ephemeral: true }));
    return true;
  }
  if (action === 'pnl_nav') {
    if (interaction.user.id !== uid) {
      await interaction.reply(payload({ title: '❌ Accès refusé', body: "Ce panneau ne t'appartient pas.", color: COLORS.gray, ephemeral: true }));
      return true;
    }
    await interaction.update(renderView(interaction.guild, interaction.values?.[0] || 'home', uid));
    return true;
  }
  const admin = interaction.guild?.ownerId === interaction.user.id || interaction.member?.permissions?.has(P.Administrator) || interaction.member?.permissions?.has(P.ManageGuild);
  if (interaction.user.id !== uid && !admin) {
    await interaction.reply(payload({ title: '❌ Accès refusé', body: "Ce panneau ne t'appartient pas.", color: COLORS.gray, ephemeral: true }));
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
    const view = arg;
    if (view === 'welcome') await require('./joinsettings').openInteraction(interaction);
    else if (view === 'soutien') await require('./soutien').openInteraction(interaction);
    else if (view === 'honeypot') await require('./honeypot').openInteraction(interaction);
    else if (view === 'container') await require('./container').openBuilderInteraction(interaction);
    return true;
  }
  return false;
}

module.exports = { VIEWS, VIEW_META, renderHome, renderView, onInteraction, canPanel };
