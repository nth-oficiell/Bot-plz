const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ChannelType, MessageFlags, PermissionFlagsBits,
} = require('discord.js');
const T = require('./ticketdata');
const owners = require('./owners');
const buyers = require('./buyers');
const { fiche, note, menu, btn, buttons, roles, channels, clean } = require('./kit');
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
    : new ContainerBuilder().addTextDisplayComponents(td('## Tickets\nChoisis ci-dessous pour ouvrir un ticket et parler à l’équipe.'));
  // Le selecteur / les boutons sont dans le container : ils s'affichent toujours avec le panel
  for (const row of openRows(d)) c.addActionRowComponents(row);
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

// L’ancien panneau : un message à nous est supprimé, un message choisi par le propriétaire garde son contenu et perd ses boutons.
async function removePanel(guild, p) {
  const { channelId, messageId, own } = p.sent;
  const old = await guild.channels.cache.get(channelId)?.messages.fetch(messageId).catch(() => null);
  if (!old) return;
  if (!own && messageId !== p.messageId) return void old.delete().catch(() => {});
  const keep = old.components.map((c) => c.toJSON()).filter((c) => !JSON.stringify(c).includes('"tk_open'));
  await old.edit({ components: keep, allowedMentions: NO_MENTIONS }).catch(() => {});
}

async function publish(interaction, d) {
  const guild = interaction.guild;
  // L’envoi peut dépasser les 3 secondes accordées par Discord.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const fail = (m) => interaction.editReply(note(m));
  const p = d.panel;
  if (!d.options.length) return fail('Ajoute au moins un type de ticket avant d’envoyer.');
  if (d.options.length > 25) return fail('25 types de ticket au maximum.');
  const channel = guild.channels.cache.get(p.channelId || interaction.channelId);
  if (!channel?.isTextBased()) return fail('Choisis un salon où je peux écrire.');
  if (p.mode !== 'message') {
    // Limite Discord : 40 composants par message (container + contenu + lignes + boutons / sélecteur)
    const own = p.mode === 'container' ? costOf(p.container) : 1;
    const rows = p.type === 'select' ? 2 : Math.ceil(d.options.length / 5) + d.options.length;
    if (1 + own + rows > 40) return fail('Trop de choses pour un seul message : réduis le container ou choisis « Avec un menu ».');
  }

  try {
    let sent;
    if (p.mode === 'message') {
      if (!p.messageId) return fail('Choisis d’abord ton message avec « Modifier ».');
      const msg = await channel.messages.fetch(p.messageId).catch(() => null);
      if (!msg) return fail('Ton message n’est pas dans ce salon : vérifie son ID.');
      if (msg.author.id !== interaction.client.user.id) return fail('Je ne peux modifier que mes propres messages.');
      const keep = msg.components.map((c) => c.toJSON()).filter((c) => !JSON.stringify(c).includes('"tk_open'));
      sent = await msg.edit({ components: [...keep, ...openRows(d).map((r) => r.toJSON())], flags: msg.flags.has(MessageFlags.IsComponentsV2) ? V2 : undefined, allowedMentions: NO_MENTIONS });
    } else {
      sent = await channel.send(panelPayload(d));
    }
    if (p.sent && p.sent.messageId !== sent.id) await removePanel(guild, p);
    p.sent = { channelId: channel.id, messageId: sent.id, ...(p.mode === 'message' ? { own: true } : {}) };
    T.save();
  } catch (e) {
    return fail(`Je n’ai pas pu envoyer le panneau : ${e.message}`);
  }
  return interaction.editReply(note(`Panneau envoyé dans <#${channel.id}>.`));
}

/* ----------------------------------- Rendu ----------------------------------- */

const TEXTS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
// Publique : moins de types et de motifs (T.LIMITS).
const MAX_OPTIONS = T.LIMITS?.options || 25;
const MAX_MOTIFS = T.LIMITS?.motifs || 24;
const validRoles = (guild, ids) => (ids || []).filter((r) => guild.roles.cache.has(r));
const channelPick = (guild, id, placeholder, value, types) => channels(id, placeholder, guild.channels.cache.has(value) ? value : null, { types });
const rolePick = (guild, id, placeholder, ids) => roles(id, placeholder, validRoles(guild, ids), { max: 25 });

function typeLines(options) {
  if (!options.length) return '*aucun*';
  if (options.length > 5) return `${options.length} types réglés`;
  return options.map((o) => `- ${o.emoji ? `${o.emoji} ` : ''}**${clean(o.text, 80)}**${o.description ? ` : ${clean(o.description, 100)}` : ''}`).join('\n');
}

function renderMain(guild, uid) {
  const d = T.get(guild.id);
  const p = d.panel;
  const id = (a) => `tkb_${a}:${uid}`;
  const n = d.options.length;
  return fiche({
    title: 'Tickets',
    side: btn(id('settings'), 'Fonctionnement'),
    parts: [
      {
        text: '**Panneau**\n-# Ce que les membres voient pour ouvrir un ticket',
        side: p.mode === 'auto' ? null : btn(id(p.mode === 'message' ? 'mode_msg' : 'mode_cont'), 'Modifier'),
        rows: [
          channelPick(guild, id('channel'), 'Salon où envoyer le panneau', p.channelId, TEXTS),
          menu(id('mode'), 'Message du panneau', [
            ['auto', 'Message tout fait', 'Un titre et une phrase déjà écrits'],
            ['message', 'Un message à moi', 'Un message déjà envoyé par le bot : les boutons vont dessous'],
            ['container', `Container fait maison (${costOf(p.container)}/${MAX_COST})`, 'Tu le composes bloc par bloc'],
          ], p.mode),
          menu(id('type'), 'Comment on ouvre un ticket', [
            ['buttons', 'Avec des boutons', 'Un bouton par type de ticket'],
            ['select', 'Avec un menu', 'Une liste à dérouler'],
          ], p.type),
        ],
      },
      {
        text: '**Prise en charge**\n-# Quand un modérateur prend un ticket. Les administrateurs voient et écrivent toujours.',
        rows: [menu(id('claim'), 'Prise en charge', [
          ['off', 'Désactivée', 'Les droits du ticket ne changent pas'],
          ['mute', 'Seul le modérateur qui prend le ticket peut écrire', 'Les autres modérateurs lisent sans écrire'],
          ['hide', 'Le ticket est caché aux autres modérateurs', 'Seul celui qui l’a pris le voit encore'],
        ], p.claimMode)],
      },
      {
        text: '**Qui peut ouvrir un ticket**\n-# Les menus, dans l’ordre : rôles demandés (aucun : tout le monde), rôles interdits',
        rows: [
          rolePick(guild, id('req'), 'Rôles demandés (aucun : tout le monde)', p.requiredRoles),
          rolePick(guild, id('forb'), 'Rôles interdits', p.forbiddenRoles),
        ],
      },
      {
        text: `**Types de ticket (${n})**\n${typeLines(d.options)}`,
        side: btn(id('addopt'), 'Ajouter un type', n >= MAX_OPTIONS),
        rows: n ? [menu(id('opts'), 'Modifier un type de ticket', d.options.map((o) => [o.id, o.text, o.description]))] : [],
      },
    ],
    rows: [buttons(btn(id('validate'), 'Envoyer le panneau'), btn(id('reset'), 'Remettre le panneau à zéro'))],
  });
}

const TOGGLES = [
  ['autoclaim', 'Prise en charge automatique', 'Le premier modérateur qui écrit prend le ticket'],
  ['closeOnLeave', 'Fermer si le membre part', 'Son ticket se ferme quand il quitte le serveur'],
  ['claimButton', 'Bouton pour prendre en charge', 'Dans chaque nouveau ticket'],
  ['closeButton', 'Bouton pour fermer', 'Dans chaque nouveau ticket'],
  ['transcriptDm', 'Copie de la discussion en MP', 'Envoyée à l’auteur à la fermeture'],
  ['rating', 'Note à la fin', 'L’auteur note l’aide reçue, de 1 à 5'],
  ['allowLinks', 'Liens autorisés', 'Sinon le lien d’un membre est effacé'],
  ['allowSpam', 'Messages répétés autorisés', 'Sinon, au-delà de 5 messages en 5 secondes, ils sont effacés'],
  ['autoDelete', 'Supprimer le salon dès la fermeture', 'Sinon il reste, avec « Rouvrir » et « Supprimer »'],
  ['manageMenu', 'Menu « Gérer » pour l’équipe', 'Renommer, ajouter quelqu’un, changer de type, réponses toutes faites…'],
  ['dmReply', 'Prévenir le membre en MP', 'Quand l’équipe lui répond et qu’il n’est plus là'],
];
const REMIND = [0, 6, 12, 24, 48, 72, 168], CLOSE = [6, 12, 24, 48, 72, 168];
const hours = (h) => (h < 48 ? `${h} heures` : `${h / 24} jours`);
const MAX_REPLIES = 25, MAX_QUESTIONS = 4;

function renderSettings(guild, uid) {
  const d = T.get(guild.id);
  const id = (a) => `tkb_${a}:${uid}`;
  return fiche({
    title: 'Fonctionnement',
    side: btn(id('home'), 'Retour'),
    parts: [
      {
        text: '**Ce qui est allumé**\n-# Coche ce que tu veux, décoche le reste.',
        rows: [menu(id('toggles'), 'Ce qui est allumé', TOGGLES, TOGGLES.map(([k]) => k).filter((k) => d.settings[k]), { min: 0, max: TOGGLES.length })],
      },
      { text: `**Texte du menu :** ${clean(d.settings.placeholder, 100)}\n-# Affiché sur le menu d’ouverture`, side: btn(id('placeholder'), 'Modifier') },
      {
        text: '**Catégorie des tickets**\n-# Pour les types qui n’ont pas la leur',
        rows: [channelPick(guild, id('defcat'), 'Catégorie des tickets', d.settings.defaultCategory, [ChannelType.GuildCategory])],
      },
      {
        text: '**Tickets ouverts en même temps**\n-# Par membre',
        rows: [menu(id('maxopen'), 'Tickets ouverts en même temps', [1, 2, 3, 4, 5].map((n) => [n, n === 1 ? 'Un seul' : `${n} au maximum`]), d.settings.maxOpen)],
      },
      {
        text: '**Membre qui ne répond plus**\n-# Le bot lui demande si c’est réglé, puis ferme le ticket',
        rows: [
          menu(id('remind'), 'Quand le relancer', REMIND.map((h) => [h, h ? `Relancer après ${hours(h)} sans réponse` : 'Ne pas relancer']), d.settings.remindHours),
          d.settings.remindHours ? menu(id('closeh'), 'Quand fermer', CLOSE.map((h) => [h, `Fermer ${hours(h)} après la relance`]), d.settings.closeHours) : null,
        ],
      },
      {
        text: `**Réponses toutes faites (${d.settings.replies.length})**\n-# L’équipe les envoie depuis le menu « Gérer » d’un ticket`,
        side: btn(id('replies'), 'Modifier'),
      },
    ],
  });
}

// Les réponses toutes faites de l'équipe.
function renderReplies(guild, uid) {
  const list = T.get(guild.id).settings.replies, id = (a) => `tkb_${a}:${uid}`;
  return fiche({
    title: 'Réponses toutes faites', sub: 'L’équipe les envoie en deux clics depuis le menu « Gérer » d’un ticket.',
    side: btn(id('settings'), 'Retour'),
    parts: [{
      text: list.length ? list.slice(0, 12).map((r) => `**${clean(r.name, 60)}**\n-# ${clean(r.text.replace(/\s+/g, ' '), 120)}`).join('\n') + (list.length > 12 ? `\n-# Et ${list.length - 12} autres dans le menu` : '') : 'Aucune pour l’instant.',
      rows: list.length ? [menu(id('rpick'), 'Modifier ou retirer une réponse', list.map((r, n) => [n, r.name, r.text.replace(/\s+/g, ' ')]))] : [],
    }],
    rows: [buttons(btn(id('radd'), 'Ajouter une réponse', list.length >= MAX_REPLIES))],
    foot: '(membre), (staff) et (serveur) sont remplacés dans le texte.',
  });
}

// Trois écrans (apparence, salon créé, questions) : tout sur un seul dépasserait les 40 composants.
function renderOption(guild, uid, sess) {
  const o = sess.draft;
  const id = (a) => `tkb_${a}:${uid}`;
  const tab = ['room', 'form'].includes(sess.tab) ? sess.tab : 'look';
  const value = (label, text, action, hint) => ({ text: `**${label} :** ${text}${hint ? `\n-# ${hint}` : ''}`, side: btn(id(action), 'Modifier') });
  const look = () => [
    value('Emoji', o.emoji || '*aucun*', 'oemoji'),
    value('Texte', clean(o.text, 80), 'otext'),
    value('Description', o.description ? clean(o.description, 100) : '*aucune*', 'odesc', 'Affichée seulement avec un menu'),
    {
      text: '**Couleur du bouton**\n-# Avec des boutons seulement',
      rows: [menu(id('ocolor'), 'Couleur du bouton', Object.entries(T.COLORS).map(([k, v]) => [k, v.label]), o.color)],
    },
  ];
  const room = () => [
    value('Nom du salon', clean(o.name, 90), 'oname', '(memberName) est remplacé par le pseudo, (numero) par le numéro du ticket'),
    {
      text: '**Où et pour qui**\n-# Dans l’ordre : la catégorie, les rôles qui ont accès, les rôles mentionnés à l’ouverture',
      rows: [
        channelPick(guild, id('ocat'), 'Catégorie (vide : celle des tickets)', o.category, [ChannelType.GuildCategory]),
        rolePick(guild, id('oaccess'), 'Rôles qui ont accès au ticket', o.accessRoles),
        rolePick(guild, id('omention'), 'Rôles mentionnés à l’ouverture', o.mentionRoles),
      ],
    },
    { text: `**Message d’ouverture**\n${clean(o.openMessage, 300)}`, side: btn(id('omsg'), 'Modifier') },
    {
      text: `**Motifs (${o.motifs.length})**\n${o.motifs.length ? clean(o.motifs.join(', '), 500) : '*aucun*'}\n-# Le membre en choisit un avant d’ouvrir`,
      side: btn(id('omotifadd'), 'Ajouter', o.motifs.length >= MAX_MOTIFS),
      rows: o.motifs.length ? [menu(id('omotifs'), 'Retirer un motif', o.motifs.slice(0, MAX_MOTIFS).map((m, i) => [`rm:${i}`, m]))] : [],
    },
    { text: '**Salon de logs**', rows: [channelPick(guild, id('olog'), 'Salon des logs de ce type', o.logChannel, TEXTS)] },
  ];
  const ask = o.questions || [];
  const questions = () => [{
    text: `**Questions (${ask.length}/${MAX_QUESTIONS})**\n${ask.length ? ask.map((q) => `- ${clean(q.label, 45)}\n-# Réponse ${q.long ? 'longue' : 'courte'}, ${q.need ? 'obligatoire' : 'facultative'}`).join('\n') : '*aucune*'}\n-# Le membre y répond avant d’ouvrir, et l’équipe a tout dès le premier message`,
    side: btn(id('oqadd'), 'Ajouter', ask.length >= MAX_QUESTIONS),
    rows: ask.length ? [menu(id('oqdel'), 'Retirer une question', ask.map((q, n) => [n, q.label]))] : [],
  }];
  return fiche({
    title: 'Type de ticket',
    side: btn(id('oback'), 'Retour'),
    parts: [
      menu(id('otab'), 'Partie à régler', [
        ['look', 'Apparence', 'Emoji, texte, description et couleur'],
        ['room', 'Salon créé', 'Nom, rôles, message, motifs et logs'],
        ['form', 'Questions', 'Ce que le membre remplit avant d’ouvrir'],
      ], tab),
      ...(tab === 'room' ? room() : tab === 'form' ? questions() : look()),
    ],
    rows: [buttons(btn(id('osave'), 'Enregistrer le type'), btn(id('odel'), 'Supprimer ce type', sess.isNew))],
    foot: 'Rien n’est gardé tant que tu n’as pas enregistré.',
  });
}

function renderContainer(guild, uid) {
  const items = T.get(guild.id).panel.container;
  const id = (a) => `tkb_${a}:${uid}`;
  const preview = containerFrom(items)
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`-# ${costOf(items)}/${MAX_COST} composants utilisés`));
  return {
    components: [
      preview,
      menu(id('csel'), 'Ajouter un bloc', [
        ['text', 'Ajouter un texte'],
        ['section', 'Ajouter une section', 'Un texte avec un bouton lien à droite'],
        ['button', 'Ajouter un bouton (lien)'],
        ['sep', 'Ajouter un séparateur'],
        ['refresh', 'Actualiser le menu', 'Après une fenêtre fermée sans valider'],
      ]),
      buttons(
        btn(id('cundo'), 'Retirer le dernier', !items.length),
        btn(id('cclear'), 'Tout retirer', !items.length),
        btn(id('cback'), 'Retour')),
    ],
    flags: V2,
    allowedMentions: NO_MENTIONS,
  };
}

function render(guild, uid, sess) {
  if (sess.view === 'settings') return renderSettings(guild, uid);
  if (sess.view === 'option') return renderOption(guild, uid, sess);
  if (sess.view === 'container') return renderContainer(guild, uid);
  if (sess.view === 'replies') return renderReplies(guild, uid);
  return renderMain(guild, uid);
}

async function open(message) {
  const sent = await message.channel.send(renderMain(message.guild, message.author.id)).catch((e) => console.error(e));
  if (sent) sessions.set(sent.id, { view: 'main' });
}

/* ------------------------------- Interactions ------------------------------- */

const TL = 'Tickets';
const modals = {
  msgid: () => modal('tkb_m_msgid', TL, [['ID du message', short('id', true, { max: 25, placeholder: 'Exemple : 123456789012345678' })]]),
  placeholder: (d) => modal('tkb_m_placeholder', TL, [['Texte du menu', short('text', true, { max: 100, value: d.settings.placeholder })]]),
  oemoji: (o) => modal('tkb_m_oemoji', TL, [['Emoji (vide pour retirer)', short('emoji', false, { max: 60, placeholder: '🎫', value: o.emoji })]]),
  otext: (o) => modal('tkb_m_otext', TL, [['Texte', short('text', true, { max: 80, value: o.text })]]),
  odesc: (o) => modal('tkb_m_odesc', TL, [['Description (vide pour retirer)', short('text', false, { max: 100, value: o.description })]]),
  oname: (o) => modal('tkb_m_oname', TL, [['Nom du salon : (memberName) = pseudo', short('text', true, { max: 90, value: o.name })]]),
  omsg: (o) => modal('tkb_m_omsg', TL, [['Message d\'ouverture de ticket', paragraph('text', true, { max: 1000, value: o.openMessage })]]),
  omotif: () => modal('tkb_m_omotif', TL, [['Motif', short('text', true, { max: 80, placeholder: 'Exemple : Question sur un achat' })]]),
  oq: () => modal('tkb_m_oq', 'Ajouter une question', [
    ['Question', short('text', true, { max: 45, placeholder: 'Exemple : Ton pseudo en jeu' })],
    ['Longueur de la réponse', radio('size', [['short', 'Courte', 'Une seule ligne'], ['long', 'Longue', 'Plusieurs lignes']])],
    ['Obligatoire ?', radio('need', [['yes', 'Obligatoire', 'Le ticket ne s’ouvre pas sans réponse'], ['no', 'Facultative', 'Le membre peut la laisser vide']])]]),
  reply: (r, n) => modal(`tkb_m_reply${n ?? ''}`, r ? 'Modifier une réponse' : 'Ajouter une réponse', [
    ['Nom (vide pour retirer)', short('name', !r, { max: 60, placeholder: 'Exemple : Demander une preuve', value: r?.name })],
    ['Texte envoyé dans le ticket', paragraph('text', !r, { max: 1500, placeholder: 'Bonjour (membre), peux-tu envoyer une capture d’écran ?', value: r?.text })]]),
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
  if (interaction.user.id !== uid) return interaction.reply(ephemeral('Ce menu ne t’appartient pas.'));
  if (!owners.isOwner(interaction.user.id) && !buyers.isBuyer(interaction.user.id) && !interaction.member.permissions.has(PermissionFlagsBits.Administrator) && !T.ADMIN(interaction.member)) {
    return interaction.reply(ephemeral('Tu n’as pas la permission de régler les tickets.'));
  }
  const guild = interaction.guild;
  const d = T.get(guild.id);
  const p = d.panel;
  const sess = sessions.get(interaction.message?.id) || { view: 'main' };
  if (interaction.message) sessions.set(interaction.message.id, sess);
  // Après un redémarrage du bot, le brouillon d'option est perdu : on revient au panneau principal
  const DRAFT_ACTIONS = /^(oemoji|otext|odesc|oname|omsg|omotifadd|oqadd|oqdel|otab|ocat|ocolor|olog|omention|oaccess|omotifs|osave|m_oemoji|m_otext|m_odesc|m_oname|m_omsg|m_omotif|m_oq)$/;
  if (!sess.draft && DRAFT_ACTIONS.test(action)) {
    sess.view = 'main';
    const payload = render(guild, uid, sess);
    return interaction.isModalSubmit() || interaction.isMessageComponent()
      ? interaction.update(payload).catch(() => interaction.reply(ephemeral('Ce panneau a expiré, rouvre les tickets.')))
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
    switch (action) {
      case 'settings': sess.view = 'settings'; return refresh();
      case 'home': sess.view = 'main'; return refresh();
      case 'placeholder': return show(modals.placeholder(d));
      case 'mode_msg': return show(modals.msgid());
      case 'mode_cont': p.mode = 'container'; sess.view = 'container'; return done();
      case 'validate': return publish(interaction, d);
      case 'reset':
        d.panel = { ...T.get(guild.id).panel, channelId: null, mode: 'auto', messageId: null, type: 'select', claimMode: 'off', requiredRoles: [], forbiddenRoles: [], container: [] };
        return done();
      case 'addopt': sess.draft = T.newOption(); sess.isNew = true; sess.tab = 'look'; sess.view = 'option'; return refresh();
      case 'oback': sess.view = 'main'; return refresh();
      case 'osave': {
        const o = sess.draft;
        if (!o) return err('Ce panneau a expiré, rouvre les tickets.');
        const i = d.options.findIndex((x) => x.id === o.id);
        if (i < 0 && d.options.length >= MAX_OPTIONS) return err(`${MAX_OPTIONS} types de ticket au maximum.`);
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
      case 'omotifadd': return show(modals.omotif());
      case 'oqadd': return show(modals.oq());
      case 'replies': sess.view = 'replies'; return refresh();
      case 'radd': return show(modals.reply());
      case 'cundo': p.container.pop(); return done();
      case 'cclear': p.container = []; return done();
      case 'cback': sess.view = 'main'; return refresh();
    }
    // Un bouton d’un ancien panneau : on réaffiche la fiche.
    return refresh();
  }

  /* Menus deroulants */
  if (interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu() || interaction.isStringSelectMenu()) {
    const v = vals();
    switch (action) {
      case 'channel': p.channelId = v[0] || null; return done();
      case 'mode':
        if (v[0] === 'message') return show(modals.msgid());
        p.mode = v[0];
        if (v[0] === 'container') sess.view = 'container';
        return done();
      case 'claim': p.claimMode = v[0]; return done();
      case 'type': p.type = v[0]; return done();
      case 'toggles':
        for (const [k] of TOGGLES) d.settings[k] = v.includes(k);
        return done();
      case 'otab': sess.tab = v[0]; return refresh();
      case 'req': p.requiredRoles = v; return done();
      case 'forb': p.forbiddenRoles = v; return done();
      case 'defcat': d.settings.defaultCategory = v[0] || null; return done();
      case 'maxopen': d.settings.maxOpen = Number(v[0]); return done();
      case 'remind': d.settings.remindHours = Number(v[0]); return done();
      case 'closeh': d.settings.closeHours = Number(v[0]); return done();
      case 'rpick': return d.settings.replies[Number(v[0])] ? show(modals.reply(d.settings.replies[Number(v[0])], v[0])) : refresh();
      case 'oqdel': sess.draft.questions?.splice(Number(v[0]), 1); return refresh();
      case 'opts': {
        const o = d.options.find((x) => x.id === v[0]);
        if (!o) return err('Ce type de ticket n’existe plus.');
        sess.draft = structuredClone(o); sess.isNew = false; sess.tab = 'look'; sess.view = 'option';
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
    if (action.startsWith('m_reply')) {
      const list = d.settings.replies, n = action.slice(7), name = txt('name'), text = txt('text');
      sess.view = 'replies';
      if (n && !list[Number(n)]) return refresh();
      if (!name || !text) { if (n) list.splice(Number(n), 1); return done(); }
      if (n) list[Number(n)] = { name, text };
      else if (list.length >= MAX_REPLIES) return err(`${MAX_REPLIES} réponses au maximum.`);
      else list.push({ name, text });
      return done();
    }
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
        if (sess.draft.motifs.length >= MAX_MOTIFS) return err(`${MAX_MOTIFS} motifs au maximum.`);
        if (!sess.draft.motifs.includes(m)) sess.draft.motifs.push(m);
        return refresh();
      }
      case 'm_oq': {
        const list = (sess.draft.questions ??= []), label = txt('text');
        if (list.length >= MAX_QUESTIONS) return err(`${MAX_QUESTIONS} questions au maximum.`);
        if (!list.some((q) => q.label === label)) list.push({ label, long: f.getRadioGroup('size') === 'long', need: f.getRadioGroup('need') !== 'no' });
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
