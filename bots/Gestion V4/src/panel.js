const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, PermissionFlagsBits: P
} = require('discord.js');
const store = require('./store');
const settings = require('./settings');
const { payload, COLORS, td, sep, V2, ContainerBuilder } = require('./core');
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

const on = v => (v ? '✅' : '❌');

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
    `**Serveur :** ${guild.name} · **Membres :** ${guild.memberCount}`,
    '',
    `**Bienvenue :** ${on(j.enabled)} · **Départ :** ${on(store.peek(guild.id, 'leave')?.enabled)}`,
    `**Soutien :** statut ${on(s.statusEnabled)} · tag ${on(s.tagEnabled)}`,
    `**Honeypot :** ${on(h.enabled)} · **Logs :** ${l.channelId ? `<#${l.channelId}>` : '❌'}`,
    `**Automod :** ${mods.length ? mods.join(', ') : 'aucun module actif'}`,
    `**Tickets :** ${on(tk.enabled)} (${Object.keys(tk.open).length} ouvert(s)) · **Vérification :** ${on(vf.enabled)}`,
    `**Réaction rôles :** ${rr} · **Répondeur auto :** ${ar} · **Sticky :** ${st}`,
    `**Suggestions :** ${on(sg.enabled)} · **Invitations :** ${on(inv.enabled)}`,
    '',
    'Sélectionne un module ci-dessous pour voir son état et l\'ouvrir.'
  ].join('\n');

  const c = new ContainerBuilder().setAccentColor(COLORS.blue)
    .addTextDisplayComponents(td('## 🛠️ Panneau de gestion'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(body))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# NexStudio • Gestion V4'));

  const menu = new StringSelectMenuBuilder().setCustomId(`pnl_nav:${uid}`).setPlaceholder('Choisir un module')
    .addOptions(Object.entries(VIEWS).map(([value, label]) =>
      new StringSelectMenuOptionBuilder().setLabel(label.slice(0, 100)).setValue(value)));

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pnl_refresh:${uid}:home`).setLabel('Actualiser').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pnl_close:${uid}`).setLabel('Fermer').setEmoji('✖️').setStyle(ButtonStyle.Danger)
  );

  return { components: [c, new ActionRowBuilder().addComponents(menu), buttons], flags: V2, allowedMentions: { parse: [] } };
}

function detailBody(guild, view, uid) {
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
      return { body: 'Constructeur de containers Components V2 : sections, boutons, séparateurs, textes, images, couleur et copie d\'un container existant.', open: 'container' };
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
  if (view === 'home') return renderHome(guild, uid);
  const info = detailBody(guild, view, uid);
  if (!info) return renderHome(guild, uid);
  const c = new ContainerBuilder().setAccentColor(COLORS.blue)
    .addTextDisplayComponents(td(`## ${VIEWS[view] || view}`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(info.body))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# Panneau de gestion • NexStudio'));

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pnl_back:${uid}`).setLabel('Retour').setEmoji('↩️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pnl_refresh:${uid}:${view}`).setLabel('Actualiser').setEmoji('🔄').setStyle(ButtonStyle.Secondary)
  );
  if (info.open) {
    row1.addComponents(new ButtonBuilder().setCustomId(`pnl_open:${uid}:${info.open}`).setLabel('Ouvrir le panneau').setEmoji('⚙️').setStyle(ButtonStyle.Primary));
  }
  return { components: [c, row1], flags: V2, allowedMentions: { parse: [] } };
}

function canPanel(interaction) {
  const user = interaction.user;
  const member = interaction.member;
  return settings.isOwner(user) || settings.isBuyer(user) || !!member?.permissions?.has(P.Administrator);
}

async function onInteraction(interaction) {
  const cid = interaction.customId || '';
  if (!cid.startsWith('pnl_')) return false;
  const [action, uid, arg] = cid.split(':');
  if (!canPanel(interaction)) {
    await interaction.reply(payload({ title: 'Panneau', body: "Tu n'as pas la permission d'utiliser ce panneau.", color: COLORS.red, ephemeral: true }));
    return true;
  }
  if (action === 'pnl_nav') {
    if (interaction.user.id !== uid) {
      await interaction.reply(payload({ title: 'Panneau', body: "Ce panneau ne t'appartient pas.", color: COLORS.red, ephemeral: true }));
      return true;
    }
    await interaction.update(renderView(interaction.guild, interaction.values[0], uid));
    return true;
  }
  if (interaction.user.id !== uid && !interaction.member?.permissions?.has(P.Administrator)) {
    await interaction.reply(payload({ title: 'Panneau', body: "Ce panneau ne t'appartient pas.", color: COLORS.red, ephemeral: true }));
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

module.exports = { VIEWS, renderHome, renderView, onInteraction, canPanel };
