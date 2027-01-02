const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ChannelType, MessageFlags, PermissionFlagsBits,
} = require('discord.js');
const T = require('./ticketdata');
const owners = require('./owners');
const buyers = require('./buyers');
const { td, sep, V2, ephemeral, short, paragraph, modal, radio, parseUrl, brut, ContainerBuilder } = require('./ui');

const NO_MENTIONS = { parse: [] };
const MAX_COST = 25;
const sessions = new Map(); // id du message -> { view, draft, isNew }

/* ------------------------------ Panneau du ticket ------------------------------ */

const costOf = (items) => items.reduce((n, i) => n + ({ text: 1, sep: 1, section: 3, button: 2 }[i.t] || 1), 0);
const linkBtn = (label, url) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);

function containerFrom(items) {
  const c = brut(new ContainerBuilder());
  for (const it of items) {
    if (it.t === 'text') c.addTextDisplayComponents(td(it.content));
    else if (it.t === 'sep') c.addSeparatorComponents(sep(it.large, it.divider));
    else if (it.t === 'section') c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(it.content)).setButtonAccessory(linkBtn(it.label, it.url)));
    else if (it.t === 'button') c.addActionRowComponents(new ActionRowBuilder().addComponents(linkBtn(it.label, it.url)));
  }
  return c;
}

const withEmoji = (builder, emoji) => { if (emoji && T.validEmoji(emoji)) builder.setEmoji(emoji); return builder; };

// Selecteur ou boutons d'ouverture de ticket
function openRows(d) {
  const { panel, options, settings } = d;
  if (panel.type === 'select') {
    const menu = new StringSelectMenuBuilder().setCustomId('tk_open_select').setPlaceholder((settings.placeholder || 'Fais un choix').slice(0, 150));
    menu.addOptions(options.map((o) => {
      const x = new StringSelectMenuOptionBuilder().setLabel(o.text.slice(0, 100)).setValue(o.id);
      if (o.description) x.setDescription(o.description.slice(0, 100));
      return withEmoji(x, o.emoji);
    }));
    return [brut(new ActionRowBuilder().addComponents(menu))];
  }
  const rows = [];
  for (let i = 0; i < options.length; i += 5) {
    rows.push(brut(new ActionRowBuilder().addComponents(options.slice(i, i + 5).map((o) =>
      withEmoji(new ButtonBuilder().setCustomId(`tk_open:${o.id}`).setLabel(o.text.slice(0, 80)).setStyle(T.COLORS[o.color]?.style || ButtonStyle.Secondary), o.emoji)))));
  }
  return rows;
}

function panelPayload(d) {
  const c = d.panel.mode === 'container' && d.panel.container.length
    ? containerFrom(d.panel.container)
    : new ContainerBuilder().addTextDisplayComponents(td('## 📨 Tickets\nUtiliser ce menu pour créer un ticket & contacter le personnel'));
  // Le selecteur / les boutons sont dans le container : ils s'affichent toujours avec le panel
  for (const row of openRows(d)) c.addActionRowComponents(row);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

async function publish(interaction, d) {
  const guild = interaction.guild;
  const fail = (m) => interaction.reply(ephemeral(m));
  const p = d.panel;
  if (!d.options.length) return fail('Ajoute au moins une option avant de valider.');
  if (d.options.length > 25) return fail('Maximum 25 options.');
  const channel = guild.channels.cache.get(p.channelId || interaction.channelId);
  if (!channel?.isTextBased()) return fail('Salon du panel invalide.');
  if (p.mode !== 'message') {
    // Limite Discord : 40 composants par message (container + contenu + lignes + boutons / sélecteur)
    const own = p.mode === 'container' ? costOf(p.container) : 1;
    const rows = p.type === 'select' ? 2 : Math.ceil(d.options.length / 5) + d.options.length;
    if (1 + own + rows > 40) return fail('Trop de composants pour un seul message : réduis le container ou passe en type « Sélecteur ».');
  }

  try {
    let sent;
    if (p.mode === 'message') {
      if (!p.messageId) return fail('Choisis d\'abord le message du panel (bouton « Choisir le message du panel »).');
      const msg = await channel.messages.fetch(p.messageId).catch(() => null);
      if (!msg) return fail('Message introuvable dans ce salon.');
      if (msg.author.id !== interaction.client.user.id) return fail('Je ne peux modifier que mes propres messages.');
      const keep = msg.components.map((c) => c.toJSON()).filter((c) => !JSON.stringify(c).includes('"tk_open'));
      sent = await msg.edit({ components: [...keep, ...openRows(d).map((r) => r.toJSON())], flags: msg.flags.has(MessageFlags.IsComponentsV2) ? V2 : undefined, allowedMentions: NO_MENTIONS });
    } else {
      sent = await channel.send(panelPayload(d));
    }
    if (p.sent && p.sent.messageId !== sent.id) {
      const old = await guild.channels.cache.get(p.sent.channelId)?.messages.fetch(p.sent.messageId).catch(() => null);
      if (old && p.mode !== 'message') old.delete().catch(() => {});
    }
    p.sent = { channelId: channel.id, messageId: sent.id };
    T.save();
  } catch (e) {
    return fail(`Impossible d'envoyer le panel : ${e.message}`);
  }
  return interaction.reply(ephemeral('Menu de ticket créé'));
}

/* ----------------------------------- Rendu ----------------------------------- */

const roleSelect = (customId, placeholder, guild, ids) => {
  const m = new RoleSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(0).setMaxValues(25);
  const valid = (ids || []).filter((r) => guild.roles.cache.has(r));
  if (valid.length) m.setDefaultRoles(valid);
  return new ActionRowBuilder().addComponents(m);
};
const channelSelect = (customId, placeholder, types, guild, id) => {
  const m = new ChannelSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setChannelTypes(types).setMinValues(0).setMaxValues(1);
  if (id && guild.channels.cache.has(id)) m.setDefaultChannels(id);
  return new ActionRowBuilder().addComponents(m);
};
const btn = (customId, label, style, emoji) => {
  const b = new ButtonBuilder().setCustomId(customId).setStyle(style);
  if (label) b.setLabel(label);
  if (emoji) b.setEmoji(emoji);
  return b;
};
const editSection = (text, customId, emoji = '✏️', style = ButtonStyle.Secondary) =>
  new SectionBuilder().addTextDisplayComponents(td(text)).setButtonAccessory(btn(customId, null, style, emoji));

function renderMain(guild, uid) {
  const d = T.get(guild.id);
  const p = d.panel;
  const id = (a) => `tkb_${a}:${uid}`;
  const modeLabel = { auto: 'Message automatique', message: 'Message existant', container: 'Container personnalisé' }[p.mode];
  const mode = (a, label, active) => btn(id(a), label, active ? ButtonStyle.Primary : ButtonStyle.Secondary);
  const choice = (a, label, active) => btn(id(a), label, active ? ButtonStyle.Primary : ButtonStyle.Secondary);

  const optMenu = new StringSelectMenuBuilder().setCustomId(id('opts')).setPlaceholder('Gérer les options').setDisabled(!d.options.length);
  if (d.options.length) {
    optMenu.addOptions(d.options.map((o) => withEmoji(new StringSelectMenuOptionBuilder().setLabel(o.text.slice(0, 100)).setValue(o.id), o.emoji)));
  } else optMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel('Aucune option').setValue('none'));

  const c = new ContainerBuilder()
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('## 📨 Paramètres des tickets'))
      .setButtonAccessory(btn(id('settings'), null, ButtonStyle.Secondary, '🛠️')))
    .addTextDisplayComponents(td(`**Message (${modeLabel})**`))
    .addActionRowComponents(channelSelect(id('channel'), 'Salon où envoyer le panel', [ChannelType.GuildText, ChannelType.GuildAnnouncement], guild, p.channelId))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      mode('mode_msg', 'Choisir le message du panel', p.mode === 'message'),
      mode('mode_auto', 'Envoyer un message automatique', p.mode === 'auto'),
      mode('mode_cont', `Container personnalisé (${costOf(p.container)}/${MAX_COST})`, p.mode === 'container'),
    ))
    .addTextDisplayComponents(td('**Type**'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      choice('type_buttons', 'Boutons', p.type === 'buttons'), choice('type_select', 'Sélecteur', p.type === 'select')))
    .addTextDisplayComponents(td('**Claim**'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      choice('claim_off', 'Désactivé', p.claimMode === 'off'),
      choice('claim_mute', 'Bloquer la parole des modérateurs', p.claimMode === 'mute'),
      choice('claim_hide', 'Masquer le salon aux modérateurs', p.claimMode === 'hide')))
    .addTextDisplayComponents(td('**Rôles requis**'))
    .addActionRowComponents(roleSelect(id('req'), 'Fais un choix', guild, p.requiredRoles))
    .addTextDisplayComponents(td('**Rôles interdits**'))
    .addActionRowComponents(roleSelect(id('forb'), 'Fais un choix', guild, p.forbiddenRoles))
    .addTextDisplayComponents(td('**Options**'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(optMenu))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      btn(id('validate'), 'Valider', ButtonStyle.Success, '✅'),
      btn(id('addopt'), 'Ajouter une option', ButtonStyle.Primary, '➕').setDisabled(d.options.length >= 25),
      btn(id('reset'), 'Réinitialisez mes choix', ButtonStyle.Danger, '❌')));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

const TOGGLES = [
  ['autoclaim', 'Autoclaim', 'Le premier modérateur qui écrit dans un ticket le claim automatiquement'],
  ['closeOnLeave', 'Fermer au départ d\'un membre'],
  ['claimButton', 'Bouton Claim'],
  ['closeButton', 'Bouton Close'],
  ['transcriptDm', 'Transcript MP'],
  ['rating', 'Notation (⭐)'],
  ['allowLinks', 'Autoriser les liens'],
  ['allowSpam', 'Autoriser le spam'],
  ['autoDelete', 'Suppression automatique des tickets fermés', 'Si activé : le ticket est supprimé dès sa fermeture (sinon : accès retiré + boutons rouvrir et supprimer)'],
];

function renderSettings(guild, uid) {
  const d = T.get(guild.id);
  const id = (a) => `tkb_${a}:${uid}`;
  const c = new ContainerBuilder()
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('## 📨 Paramètres des tickets'))
      .setButtonAccessory(btn(id('home'), null, ButtonStyle.Secondary, '🏠')));
  for (const [key, label, desc] of TOGGLES) {
    const on = d.settings[key];
    c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(`**${label}**${desc ? `\n-# ${desc}` : ''}`))
      .setButtonAccessory(btn(id(`t_${key}`), null, on ? ButtonStyle.Success : ButtonStyle.Danger, on ? '✅' : '❌')));
  }
  c.addSectionComponents(editSection(`**Placeholder du panel**\n-# ${d.settings.placeholder}`, id('placeholder')));
  c.addActionRowComponents(channelSelect(id('defcat'), 'Catégorie par défaut des tickets', [ChannelType.GuildCategory], guild, d.settings.defaultCategory));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

const clip = (s, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function renderOption(guild, uid, sess) {
  const o = sess.draft;
  const id = (a) => `tkb_${a}:${uid}`;
  const colorMenu = new StringSelectMenuBuilder().setCustomId(id('ocolor')).setPlaceholder('Fais un choix').addOptions(
    Object.entries(T.COLORS).map(([value, v]) => new StringSelectMenuOptionBuilder().setLabel(v.label).setValue(value).setDefault(o.color === value)));
  const motifMenu = new StringSelectMenuBuilder().setCustomId(id('omotifs')).setPlaceholder('Gérer les motifs');
  motifMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel('Ajouter un motif').setValue('add').setEmoji('➕'));
  o.motifs.slice(0, 24).forEach((m, i) => motifMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel(`Retirer : ${m}`.slice(0, 100)).setValue(`rm:${i}`)));

  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## ⚙️ Paramètres d\'option'))
    .addActionRowComponents(channelSelect(id('ocat'), `Catégorie : ${o.category && guild.channels.cache.get(o.category)?.name || 'aucune (catégorie par défaut)'}`, [ChannelType.GuildCategory], guild, o.category))
    .addSectionComponents(editSection(`**Emoji**\n${o.emoji || 'Aucun'}`, id('oemoji')))
    .addSectionComponents(editSection(`**Texte**\n${o.text}`, id('otext')))
    .addSectionComponents(editSection(`**Description** *(Sélecteur seulement)*\n${o.description || 'Aucune description'}`, id('odesc')))
    .addTextDisplayComponents(td(`**Couleur (actuel: ${T.COLORS[o.color].label})**`))
    .addActionRowComponents(new ActionRowBuilder().addComponents(colorMenu))
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('**Salon de logs**'))
      .setButtonAccessory(btn(id('ologdel'), 'Supprimer le salon de logs', ButtonStyle.Secondary, '📡').setDisabled(!o.logChannel)))
    .addActionRowComponents(channelSelect(id('olog'), 'Fais un choix', [ChannelType.GuildText, ChannelType.GuildAnnouncement], guild, o.logChannel))
    .addActionRowComponents(roleSelect(id('omention'), 'Rôles mentionnés', guild, o.mentionRoles))
    .addSectionComponents(editSection(`**Nom du salon**\n${clip(o.name)}`, id('oname')))
    .addSectionComponents(editSection(`**Message d'ouverture de ticket**\n${clip(o.openMessage.replace(/\n/g, ' '), 150)}`, id('omsg')))
    .addActionRowComponents(roleSelect(id('oaccess'), 'Rôles ayant accès', guild, o.accessRoles))
    .addActionRowComponents(new ActionRowBuilder().addComponents(motifMenu))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      btn(id('osave'), 'Valider l\'option', ButtonStyle.Success, '✅'),
      btn(id('odel'), 'Supprimer l\'option', ButtonStyle.Danger, '❌').setDisabled(sess.isNew),
      btn(id('oback'), 'Retour', ButtonStyle.Primary, '↩️')));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

function renderContainer(guild, uid) {
  const d = T.get(guild.id);
  const items = d.panel.container;
  const id = (a) => `tkb_${a}:${uid}`;
  const preview = containerFrom(items)
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`-# ${costOf(items)}/${MAX_COST} composants utilisés`));
  const menu = new StringSelectMenuBuilder().setCustomId(id('csel')).setPlaceholder('Sélectionnez une option').addOptions(
    new StringSelectMenuOptionBuilder().setLabel('» Actualiser le sélecteur').setValue('refresh').setEmoji('🔄'),
    new StringSelectMenuOptionBuilder().setLabel('Ajouter une section').setValue('section').setEmoji('🧱'),
    new StringSelectMenuOptionBuilder().setLabel('Ajouter un bouton (lien)').setValue('button').setEmoji('🔗'),
    new StringSelectMenuOptionBuilder().setLabel('Ajouter un séparateur').setValue('sep').setEmoji('➖'),
    new StringSelectMenuOptionBuilder().setLabel('Ajouter un texte').setValue('text').setEmoji('💬'));
  return {
    components: [
      preview,
      new ActionRowBuilder().addComponents(menu),
      new ActionRowBuilder().addComponents(
        btn(id('cundo'), 'Retirer le dernier composant', ButtonStyle.Danger).setDisabled(!items.length),
        btn(id('cclear'), null, ButtonStyle.Secondary, '🗑️').setDisabled(!items.length),
        btn(id('cback'), 'Retour au panel', ButtonStyle.Primary, '↩️')),
    ],
    flags: V2,
    allowedMentions: NO_MENTIONS,
  };
}

function render(guild, uid, sess) {
  if (sess.view === 'settings') return renderSettings(guild, uid);
  if (sess.view === 'option') return renderOption(guild, uid, sess);
  if (sess.view === 'container') return renderContainer(guild, uid);
  return renderMain(guild, uid);
}

async function open(message) {
  const sent = await message.channel.send(renderMain(message.guild, message.author.id)).catch((e) => console.error(e));
  if (sent) sessions.set(sent.id, { view: 'main' });
}

/* ------------------------------- Interactions ------------------------------- */

const TL = 'Ticket Builder';
const modals = {
  msgid: () => modal('tkb_m_msgid', TL, [['ID du message', short('id', true, { max: 25, placeholder: 'Exemple : 123456789012345678' })]]),
  placeholder: (d) => modal('tkb_m_placeholder', TL, [['Placeholder du panel', short('text', true, { max: 100, value: d.settings.placeholder })]]),
  oemoji: (o) => modal('tkb_m_oemoji', TL, [['Emoji (vide pour retirer)', short('emoji', false, { max: 60, placeholder: '🎫', value: o.emoji })]]),
  otext: (o) => modal('tkb_m_otext', TL, [['Texte', short('text', true, { max: 80, value: o.text })]]),
  odesc: (o) => modal('tkb_m_odesc', TL, [['Description (vide pour retirer)', short('text', false, { max: 100, value: o.description })]]),
  oname: (o) => modal('tkb_m_oname', TL, [['Nom du salon : (memberName) = pseudo', short('text', true, { max: 90, value: o.name })]]),
  omsg: (o) => modal('tkb_m_omsg', TL, [['Message d\'ouverture de ticket', paragraph('text', true, { max: 1000, value: o.openMessage })]]),
  omotif: () => modal('tkb_m_omotif', TL, [['Motif', short('text', true, { max: 80, placeholder: 'Exemple : Question sur un achat' })]]),
  ctext: () => modal('tkb_m_ctext', 'Ajouter un texte', [['Texte', paragraph('text', true, { max: 2000, placeholder: 'Le texte (markdown accepté)' })]]),
  csection: () => modal('tkb_m_csection', 'Ajouter une section', [
    ['Texte de la section', paragraph('text', true, { max: 1000 })],
    ['Texte du bouton', short('label', true, { max: 80 })],
    ['Lien du bouton', short('url', true, { max: 512, placeholder: 'https://...' })]]),
  cbutton: () => modal('tkb_m_cbutton', 'Ajouter un bouton', [
    ['Texte du bouton', short('label', true, { max: 80 })],
    ['Lien du bouton', short('url', true, { max: 512, placeholder: 'https://...' })]]),
  csep: () => modal('tkb_m_csep', 'Ajouter un séparateur', [
    ['Choix du séparateur', radio('size', [['small', 'Petit', 'Un séparateur discret'], ['large', 'Grand', 'Un séparateur large']])],
    ['Choix de ligne visible', radio('line', [['visible', 'Visible', 'La ligne sera affichée'], ['invisible', 'Invisible', 'La ligne sera masquée']])]]),
};

async function onInteraction(interaction) {
  const [head, uid] = interaction.customId.split(':');
  const action = head.slice(4); // retire "tkb_"
  if (interaction.user.id !== uid) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  if (!owners.isOwner(interaction.user.id) && !buyers.isBuyer(interaction.user.id) && !interaction.member.permissions.has(PermissionFlagsBits.Administrator) && !T.ADMIN(interaction.member)) {
    return interaction.reply(ephemeral('Permission insuffisante.'));
  }
  const guild = interaction.guild;
  const d = T.get(guild.id);
  const p = d.panel;
  const sess = sessions.get(interaction.message?.id) || { view: 'main' };
  if (interaction.message) sessions.set(interaction.message.id, sess);
  // Après un redémarrage du bot, le brouillon d'option est perdu : on revient au panneau principal
  const DRAFT_ACTIONS = /^(oemoji|otext|odesc|oname|omsg|ologdel|ocat|ocolor|olog|omention|oaccess|omotifs|osave|m_oemoji|m_otext|m_odesc|m_oname|m_omsg|m_omotif)$/;
  if (!sess.draft && DRAFT_ACTIONS.test(action)) {
    sess.view = 'main';
    const payload = render(guild, uid, sess);
    return interaction.isModalSubmit() || interaction.isMessageComponent()
      ? interaction.update(payload).catch(() => interaction.reply(ephemeral('Session expirée, rouvre le menu.')))
      : null;
  }
  const refresh = () => interaction.update(render(guild, uid, sess));
  const err = (m) => interaction.reply(ephemeral(m));
  const done = () => { T.save(); return refresh(); };
  const vals = () => interaction.values;
  // Les formulaires portent l'identifiant de leur proprietaire, comme les boutons et menus
  const show = (m) => interaction.showModal(m.setCustomId(`${m.data.custom_id}:${uid}`));

  /* Boutons */
  if (interaction.isButton()) {
    if (action.startsWith('t_')) { const k = action.slice(2); d.settings[k] = !d.settings[k]; return done(); }
    switch (action) {
      case 'settings': sess.view = 'settings'; return refresh();
      case 'home': sess.view = 'main'; return refresh();
      case 'placeholder': return show(modals.placeholder(d));
      case 'mode_msg': return show(modals.msgid());
      case 'mode_auto': p.mode = 'auto'; return done();
      case 'mode_cont': p.mode = 'container'; sess.view = 'container'; return done();
      case 'type_buttons': p.type = 'buttons'; return done();
      case 'type_select': p.type = 'select'; return done();
      case 'claim_off': p.claimMode = 'off'; return done();
      case 'claim_mute': p.claimMode = 'mute'; return done();
      case 'claim_hide': p.claimMode = 'hide'; return done();
      case 'validate': return publish(interaction, d);
      case 'reset':
        d.panel = { ...T.get(guild.id).panel, channelId: null, mode: 'auto', messageId: null, type: 'select', claimMode: 'off', requiredRoles: [], forbiddenRoles: [], container: [] };
        return done();
      case 'addopt': sess.draft = T.newOption(); sess.isNew = true; sess.view = 'option'; return refresh();
      case 'oback': sess.view = 'main'; return refresh();
      case 'osave': {
        const o = sess.draft;
        if (!o) return err('Session expirée, rouvre le menu.');
        const i = d.options.findIndex((x) => x.id === o.id);
        if (i >= 0) d.options[i] = o; else d.options.push(o);
        sess.view = 'main';
        return done();
      }
      case 'odel':
        d.options = d.options.filter((x) => x.id !== sess.draft?.id);
        sess.view = 'main';
        return done();
      case 'oemoji': return show(modals.oemoji(sess.draft));
      case 'otext': return show(modals.otext(sess.draft));
      case 'odesc': return show(modals.odesc(sess.draft));
      case 'oname': return show(modals.oname(sess.draft));
      case 'omsg': return show(modals.omsg(sess.draft));
      case 'ologdel': sess.draft.logChannel = null; return refresh();
      case 'cundo': p.container.pop(); return done();
      case 'cclear': p.container = []; return done();
      case 'cback': sess.view = 'main'; return refresh();
    }
    return;
  }

  /* Menus deroulants */
  if (interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu() || interaction.isStringSelectMenu()) {
    const v = vals();
    switch (action) {
      case 'channel': p.channelId = v[0] || null; return done();
      case 'req': p.requiredRoles = v; return done();
      case 'forb': p.forbiddenRoles = v; return done();
      case 'defcat': d.settings.defaultCategory = v[0] || null; return done();
      case 'opts': {
        const o = d.options.find((x) => x.id === v[0]);
        if (!o) return err('Option introuvable.');
        sess.draft = structuredClone(o); sess.isNew = false; sess.view = 'option';
        return refresh();
      }
      case 'ocat': sess.draft.category = v[0] || null; return refresh();
      case 'ocolor': sess.draft.color = v[0]; return refresh();
      case 'olog': sess.draft.logChannel = v[0] || null; return refresh();
      case 'omention': sess.draft.mentionRoles = v; return refresh();
      case 'oaccess': sess.draft.accessRoles = v; return refresh();
      case 'omotifs':
        if (v[0] === 'add') return show(modals.omotif());
        sess.draft.motifs.splice(Number(v[0].slice(3)), 1);
        return refresh();
      case 'csel': {
        if (v[0] === 'refresh') return refresh();
        if (costOf(p.container) >= MAX_COST) return err(`Limite de ${MAX_COST} composants atteinte.`);
        return show(modals[`c${v[0]}`]());
      }
    }
    return;
  }

  /* Formulaires */
  if (interaction.isModalSubmit()) {
    const f = interaction.fields;
    const txt = (k) => f.getTextInputValue(k).trim();
    const addItem = (item) => {
      if (costOf([...p.container, item]) > MAX_COST) return err(`Limite de ${MAX_COST} composants atteinte.`);
      if ([...p.container, item].reduce((n, x) => n + (x.content?.length || 0), 0) > 3800) return err('Limite de 3800 caractères de texte atteinte.');
      p.container.push(item);
      p.mode = 'container';
      return done();
    };
    switch (action) {
      case 'm_msgid':
        p.messageId = txt('id'); p.mode = 'message';
        return done();
      case 'm_placeholder': d.settings.placeholder = txt('text'); return done();
      case 'm_oemoji': {
        const e = txt('emoji');
        if (e && !T.fixEmoji(e)) return err('Emoji invalide. Utilise un emoji classique ou personnalisé du serveur (<:nom:id>).');
        sess.draft.emoji = e ? T.fixEmoji(e) : null;
        return refresh();
      }
      case 'm_otext': sess.draft.text = txt('text'); return refresh();
      case 'm_odesc': sess.draft.description = txt('text'); return refresh();
      case 'm_oname': sess.draft.name = txt('text'); return refresh();
      case 'm_omsg': sess.draft.openMessage = txt('text'); return refresh();
      case 'm_omotif': {
        const m = txt('text');
        if (sess.draft.motifs.length >= 24) return err('Maximum 24 motifs.');
        if (!sess.draft.motifs.includes(m)) sess.draft.motifs.push(m);
        return refresh();
      }
      case 'm_ctext': return addItem({ t: 'text', content: txt('text') });
      case 'm_csection': {
        const url = parseUrl(txt('url'));
        if (!url) return err('Lien invalide.');
        return addItem({ t: 'section', content: txt('text'), label: txt('label'), url });
      }
      case 'm_cbutton': {
        const url = parseUrl(txt('url'));
        if (!url) return err('Lien invalide.');
        return addItem({ t: 'button', label: txt('label'), url });
      }
      case 'm_csep': return addItem({ t: 'sep', large: f.getRadioGroup('size') === 'large', divider: f.getRadioGroup('line') !== 'invisible' });
    }
  }
}

module.exports = { open, onInteraction, panelPayload, openRows, containerFrom };
