const {
  ActionRowBuilder, ButtonBuilder, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ModalBuilder, LabelBuilder, ChannelType, MessageFlags, PermissionFlagsBits: P,
} = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const T = require('./ticketdata');
const { fiche, note, menu, btn, buttons, roles, channels, clean } = require('./kit');
const { containerFrom } = require('./tickets');
const { td, sep, V2, ephemeral, short, paragraph, modal, radio, parseUrl, brut, ContainerBuilder } = require('./ui');

const KEY = 'rolemenu';
const MAX_COST = 25;
const NONE = { parse: [] };
const EXPIRED = 'Ce panneau a expiré : relance `+rolemenu`.';
const sessions = new Map(); // id du message -> { view, opt, isNew }
const DANGEROUS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageMessages, P.MentionEveryone];

const blank = () => ({ multiple: true, channelId: null, mode: 'auto', messageId: null, type: 'buttons', style: 'toggle', required: [], forbidden: [], container: [], options: [] });
function data(guildId) {
  const d = store.get(guildId, KEY, { draft: blank(), menus: {} });
  d.draft = Object.assign(blank(), d.draft);
  d.menus = d.menus || {};
  // Répare les emojis déjà enregistrés que Discord refuse
  for (const m of [d.draft, ...Object.values(d.menus)]) for (const o of m.options) if (o.emoji) o.emoji = T.fixEmoji(o.emoji);
  return d;
}

/* ----------------------------- Utilitaires ----------------------------- */
const costOf = (items) => items.reduce((n, i) => n + ({ text: 1, sep: 1, section: 3, button: 2 }[i.t] || 1), 0);
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const emojiKey = (e) => (e.match(/:(\d+)>$/)?.[1] || e).replace(/\uFE0F/g, '');

// Un rôle donnable : sous le bot, non géré, sans permission sensible
const usable = (role) => !!role && role.id !== role.guild.id && !role.managed && role.editable && !role.permissions.any(DANGEROUS);

/* ------------------------------- Panel public ------------------------------- */
function roleButton(id, o) {
  const b = new ButtonBuilder().setCustomId(id).setStyle(T.COLORS[o.color].style);
  if (o.text || !o.emoji) b.setLabel(o.text || 'Rôle');
  if (o.emoji) b.setEmoji(o.emoji);
  return b;
}
function menuRows(m) {
  if (m.type === 'reaction') return [];
  if (m.type === 'select') {
    const s = new StringSelectMenuBuilder().setCustomId('rm_pick').setPlaceholder('Choisis un rôle')
      .setMinValues(1).setMaxValues(m.multiple ? m.options.length : 1);
    s.addOptions(m.options.map((o) => {
      const x = new StringSelectMenuOptionBuilder().setValue(o.id).setLabel((o.text || 'Rôle').slice(0, 100));
      if (o.description) x.setDescription(o.description);
      if (o.emoji) x.setEmoji(o.emoji);
      return x;
    }));
    return [brut(row(s))];
  }
  const rows = [];
  for (let i = 0; i < m.options.length; i += 5) {
    rows.push(brut(row(...m.options.slice(i, i + 5).map((o) =>
      roleButton(`rm_use:${o.id}`, o)))));
  }
  return rows;
}

function autoPayload(m) {
  const c = m.mode === 'container' && m.container.length
    ? containerFrom(m.container)
    : new ContainerBuilder().addTextDisplayComponents(
      td(`## Choisis ton rôle\n${m.options.map((o) => `- ${o.emoji ? `${o.emoji} ` : ''}<@&${o.roleId}>`).join('\n')}`));
  return { components: [c, ...menuRows(m)], flags: V2, allowedMentions: NONE };
}

async function publish(i) {
  const d = data(i.guild.id);
  const m = d.draft;
  const fail = (t) => i.editReply(note(t));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (!m.options.length) return fail('Ajoute au moins un rôle avant d’envoyer.');
  if (m.options.some((o) => !usable(i.guild.roles.cache.get(o.roleId)))) return fail('Un des rôles ne peut plus être donné (supprimé, au-dessus du mien ou avec une permission sensible).');
  if (m.type === 'reaction') {
    const keys = m.options.map((o) => o.emoji && emojiKey(o.emoji));
    if (keys.some((k) => !k) || new Set(keys).size !== keys.length) return fail('Avec des réactions, chaque rôle doit avoir un emoji différent.');
    if (keys.length > 20) return fail('20 réactions au maximum par message.');
  }
  const channel = i.guild.channels.cache.get(m.channelId || i.channelId);
  if (!channel?.isTextBased()) return fail('Choisis un salon où je peux écrire.');
  // 40 composants au plus par message : le container fait maison et les boutons des rôles les partagent.
  const used = m.mode === 'container' ? 1 + costOf(m.container) : 2;
  const more = m.type === 'select' ? 2 : m.type === 'buttons' ? Math.ceil(m.options.length / 5) + m.options.length : 0;
  if (m.mode !== 'message' && used + more > 40) return fail('Trop de choses pour un seul message : réduis le container ou choisis « Menu ».');
  try {
    let sent;
    if (m.mode === 'message') {
      const msg = await channel.messages.fetch(m.messageId).catch(() => null);
      if (!msg) return fail('Ton message n’est pas dans le salon choisi : vérifie son ID.');
      if (msg.author.id !== i.client.user.id && m.type !== 'reaction') return fail('Je ne peux ajouter des boutons qu’à mes propres messages.');
      if (msg.author.id === i.client.user.id) {
        const keep = msg.components.map((c) => c.toJSON()).filter((c) => !/"custom_id":"rm_/.test(JSON.stringify(c)));
        sent = await msg.edit({ components: [...keep, ...menuRows(m)], allowedMentions: NONE });
      } else sent = msg;
    } else sent = await channel.send(autoPayload(m));
    if (m.type === 'reaction') for (const o of m.options) await sent.react(o.emoji);
    d.menus[sent.id] = structuredClone(m);
    store.save();
    return i.editReply(note(`Message envoyé dans <#${channel.id}>.`));
  } catch (e) {
    return fail(`Je n’ai pas pu envoyer le message : ${e.message}`);
  }
}

const roleName = (guild, o) => o.text || guild.roles.cache.get(o.roleId)?.name || 'Rôle';
const roleIds = (guild, ids) => ids.filter((r) => guild.roles.cache.has(r));
function roleLines(options) {
  if (!options.length) return '*aucun*';
  if (options.length > 5) return `${options.length} rôles réglés`;
  return options.map((o) => `- ${o.emoji ? `${o.emoji} ` : ''}<@&${o.roleId}>${o.text ? ` : ${clean(o.text, 80)}` : ''}`).join('\n');
}
// kit.menu ne connaît pas les emojis : ceux des rôles sont ajoutés après.
function optionMenu(id, guild, options) {
  const r = menu(id, 'Modifier un rôle', options.map((o) => [o.id, roleName(guild, o)]));
  r.components[0].options.forEach((x, n) => { if (options[n].emoji) x.setEmoji(options[n].emoji); });
  return r;
}

/* --------------------------------- Builder --------------------------------- */
function renderMain(guild, uid) {
  const m = data(guild.id).draft;
  const id = (a) => `rmb_${a}:${uid}`;
  const n = m.options.length;
  return fiche({
    title: 'Rôles par menu',
    parts: [
      {
        text: '**Panneau**\n-# Ce que les membres voient',
        side: m.mode === 'auto' ? null : btn(id(m.mode === 'message' ? 'msg' : 'cont'), 'Modifier'),
        rows: [
          channels(id('channel'), 'Salon où envoyer le panneau', guild.channels.cache.has(m.channelId) ? m.channelId : null, { types: [ChannelType.GuildText, ChannelType.GuildAnnouncement] }),
          menu(id('mode'), 'Message du panneau', [
            ['auto', 'Message tout fait', 'La liste des rôles, déjà écrite'],
            ['message', 'Un message à moi', 'Un message du salon choisi, donné par son ID'],
            ['container', `Container fait maison (${costOf(m.container)}/${MAX_COST})`, 'Tu le composes bloc par bloc'],
          ], m.mode),
          menu(id('type'), 'Apparence', [
            ['buttons', 'Boutons', 'Un bouton par rôle'],
            ['select', 'Menu', 'Une liste à dérouler'],
            ['reaction', 'Réactions', 'Une réaction par rôle, chaque rôle a son emoji'],
          ], m.type),
        ],
      },
      {
        text: `**Règles**\n**Plusieurs rôles à la fois :** ${m.multiple ? 'oui' : 'non'}\n-# Les menus, dans l’ordre : ce que fait un clic, les rôles demandés, les rôles interdits`,
        side: btn(id('multi'), m.multiple ? 'Désactiver' : 'Activer'),
        rows: [
          menu(id('style'), 'Ce que fait un clic', [
            ['toggle', 'Donner ou retirer', 'Un clic donne le rôle, un autre le retire'],
            ['give', 'Donner seulement'],
            ['take', 'Retirer seulement'],
          ], m.style),
          roles(id('req'), 'Rôles demandés (aucun : tout le monde)', roleIds(guild, m.required), { max: 25 }),
          roles(id('forb'), 'Rôles interdits', roleIds(guild, m.forbidden), { max: 25 }),
        ],
      },
      {
        text: `**Rôles proposés (${n})**\n${roleLines(m.options)}`,
        side: btn(id('addopt'), 'Ajouter un rôle', n >= 25),
        rows: n ? [optionMenu(id('opts'), guild, m.options)] : [],
      },
    ],
    rows: [buttons(btn(id('validate'), 'Envoyer'), btn(id('reset'), 'Tout remettre à zéro'))],
  });
}

function renderOption(uid, sess) {
  const o = sess.opt;
  const id = (a) => `rmb_${a}:${uid}`;
  const value = (label, text, action, hint) => ({ text: `**${label} :** ${text}${hint ? `\n-# ${hint}` : ''}`, side: btn(id(action), 'Modifier') });
  return fiche({
    title: 'Rôle proposé',
    side: btn(id('oback'), 'Retour'),
    parts: [
      value('Rôle', o.roleId ? `<@&${o.roleId}>` : '*à choisir*', 'orole'),
      value('Texte', o.text ? clean(o.text, 80) : '*aucun*', 'otext', 'Sur le bouton ou dans le menu'),
      value('Description', o.description ? clean(o.description, 100) : '*aucune*', 'odesc', 'Affichée seulement avec un menu'),
      value('Emoji', o.emoji || '*aucun*', 'oemoji'),
      {
        text: '**Couleur du bouton**\n-# Avec des boutons seulement',
        rows: [menu(id('ocolor'), 'Couleur du bouton', Object.entries(T.COLORS).map(([k, v]) => [k, v.label]), o.color)],
      },
    ],
    rows: [buttons(btn(id('osave'), 'Enregistrer ce rôle', !o.roleId), btn(id('odel'), 'Retirer ce rôle', sess.isNew))],
    foot: 'Rien n’est gardé tant que tu n’as pas enregistré.',
  });
}

function renderContainer(guild, uid) {
  const items = data(guild.id).draft.container;
  const id = (a) => `rmb_${a}:${uid}`;
  const preview = containerFrom(items).addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# ${costOf(items)}/${MAX_COST} composants utilisés`));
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
    allowedMentions: NONE,
  };
}

const render = (guild, uid, s) => (s.view === 'option' ? renderOption(uid, s) : s.view === 'container' ? renderContainer(guild, uid) : renderMain(guild, uid));

async function open(message) {
  const sent = await message.channel.send(renderMain(message.guild, message.author.id)).catch((e) => console.error('[+rolemenu]', e));
  if (sent) sessions.set(sent.id, { view: 'main' });
}

const TITLE = 'Rôles par menu';
const form = (name, label, input) => modal(`rmb_m_${name}`, TITLE, [[label, input]]);
const modals = {
  msg: () => form('msg', 'ID du message', short('v', true, { max: 25, placeholder: 'Exemple : 1232287527998849125' })),
  orole: () => new ModalBuilder().setCustomId('rmb_m_orole').setTitle(TITLE).addLabelComponents(
    new LabelBuilder().setLabel('Rôle').setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId('v').setPlaceholder('Choisis le rôle à proposer').setRequired(true))),
  otext: (o) => form('otext', 'Texte (vide pour retirer)', short('v', false, { max: 80, value: o.text })),
  odesc: (o) => form('odesc', 'Description (vide pour retirer)', short('v', false, { max: 100, value: o.description })),
  oemoji: (o) => form('oemoji', 'Emoji (vide pour retirer)', short('v', false, { max: 60, placeholder: 'Exemple : 💬', value: o.emoji })),
  ctext: () => form('ctext', 'Texte', paragraph('text', true, { max: 2000 })),
  csection: () => modal('rmb_m_csection', 'Ajouter une section', [['Texte', paragraph('text', true, { max: 1000 })], ['Texte du bouton', short('label', true, { max: 80 })], ['Lien', short('url', true, { max: 512 })]]),
  cbutton: () => modal('rmb_m_cbutton', 'Ajouter un bouton', [['Texte du bouton', short('label', true, { max: 80 })], ['Lien', short('url', true, { max: 512 })]]),
  csep: () => modal('rmb_m_csep', 'Ajouter un séparateur', [
    ['Taille', radio('size', [['small', 'Petit', 'Discret'], ['large', 'Grand', 'Large']])],
    ['Ligne', radio('line', [['visible', 'Visible', 'Ligne affichée'], ['invisible', 'Invisible', 'Ligne masquée']])]]),
};

async function onBuilder(i) {
  const [head, uid] = i.customId.split(':');
  const a = head.slice(4);
  if (i.user.id !== uid) return i.reply(ephemeral('Ce menu ne t’appartient pas.'));
  const s = sessions.get(i.message?.id);
  if (!s) return i.reply(ephemeral(EXPIRED));
  const guild = i.guild;
  const d = data(guild.id);
  const m = d.draft;
  // Si Discord refuse quand même un emoji (ex : emoji d'un serveur inaccessible), on le retire au lieu de planter
  const refresh = async () => {
    store.save();
    try { return await i.update(render(guild, uid, s)); } catch (e) {
      if (!String(e.message).includes('INVALID_EMOJI')) throw e;
      for (const o of [...d.draft.options, s.opt]) if (o) o.emoji = null;
      store.save();
      await i.update(render(guild, uid, s));
      return i.followUp(ephemeral('Discord a refusé un emoji : ceux des rôles ont été retirés, remets-les.'));
    }
  };
  const err = (t) => i.reply(ephemeral(t));
  const show = (md) => i.showModal(md.setCustomId(`${md.data.custom_id}:${uid}`));
  if (!s.opt && s.view === 'option') s.view = 'main';

  if (i.isModalSubmit()) {
    const f = i.fields;
    const v = (k = 'v') => f.getTextInputValue(k).trim();
    const addItem = (item) => {
      if (costOf([...m.container, item]) > MAX_COST) return err(`Limite de ${MAX_COST} composants atteinte.`);
      if ([...m.container, item].reduce((n, x) => n + (x.content?.length || 0), 0) > 3800) return err('Limite de 3800 caractères de texte atteinte.');
      m.container.push(item);
      return refresh();
    };
    if (a.startsWith('m_o') && !s.opt) return err(EXPIRED);
    switch (a) {
      case 'm_msg':
        if (!/^\d{17,20}$/.test(v())) return err('Cet ID de message n’est pas valide.');
        m.messageId = v(); m.mode = 'message'; return refresh();
      case 'm_orole': {
        const role = guild.roles.cache.get(f.getSelectedRoles('v').first()?.id);
        if (!usable(role)) return err('Rôle refusé : il doit être sous le rôle du bot, non géré par une intégration et sans permission sensible.');
        const boss = uid === guild.ownerId || owners.isOwner(uid) || buyers.isBuyer(uid);
        if (!boss && role.position >= i.member.roles.highest.position) return err('Ce rôle est au-dessus ou égal à ton rôle le plus haut.');
        if (m.options.some((o) => o.roleId === role.id && o.id !== s.opt.id)) return err('Ce rôle est déjà proposé.');
        s.opt.roleId = role.id; return refresh();
      }
      case 'm_otext': s.opt.text = v(); return refresh();
      case 'm_odesc': s.opt.description = v(); return refresh();
      case 'm_oemoji':
        if (v() && !T.fixEmoji(v())) return err('Emoji invalide.');
        s.opt.emoji = v() ? T.fixEmoji(v()) : null; return refresh();
      case 'm_ctext': return addItem({ t: 'text', content: v('text') });
      case 'm_csep': return addItem({ t: 'sep', large: f.getRadioGroup('size') === 'large', divider: f.getRadioGroup('line') !== 'invisible' });
      case 'm_csection': case 'm_cbutton': {
        const url = parseUrl(v('url'));
        if (!url) return err('Lien invalide.');
        return addItem(a === 'm_csection' ? { t: 'section', content: v('text'), label: v('label'), url } : { t: 'button', label: v('label'), url });
      }
      default: return null;
    }
  }

  if (!i.isButton()) {
    const x = i.values;
    if (a === 'channel') m.channelId = x[0] || null;
    else if (a === 'req') m.required = x;
    else if (a === 'forb') m.forbidden = x;
    else if (a === 'type') m.type = x[0];
    else if (a === 'style') m.style = x[0];
    else if (a === 'ocolor') { if (!s.opt) return err(EXPIRED); s.opt.color = x[0]; }
    else if (a === 'mode') {
      if (x[0] === 'message') return show(modals.msg());
      m.mode = x[0];
      if (x[0] === 'container') s.view = 'container';
    } else if (a === 'opts') {
      const o = m.options.find((y) => y.id === x[0]);
      if (!o) return err('Ce rôle n’est plus dans la liste.');
      s.opt = { ...o }; s.isNew = false; s.view = 'option';
    } else if (a === 'csel') {
      if (x[0] !== 'refresh') return show(modals[`c${x[0]}`]());
    }
    return refresh();
  }

  if (a === 'msg') return show(modals.msg());
  else if (['orole', 'otext', 'odesc', 'oemoji'].includes(a)) return s.opt ? show(modals[a](s.opt)) : err(EXPIRED);
  else if (a === 'validate') return publish(i);
  else if (a === 'multi') m.multiple = !m.multiple;
  else if (a === 'cont') { m.mode = 'container'; s.view = 'container'; }
  else if (a === 'cundo') m.container.pop();
  else if (a === 'cclear') m.container = [];
  else if (a === 'cback' || a === 'oback') s.view = 'main';
  else if (a === 'reset') d.draft = blank();
  else if (a === 'addopt') {
    s.opt = { id: Date.now().toString(36), roleId: null, text: '', description: '', emoji: null, color: 'grey' };
    s.isNew = true;
    s.view = 'option';
  } else if (a === 'osave' && s.opt?.roleId) {
    const n = m.options.findIndex((o) => o.id === s.opt.id);
    if (n >= 0) m.options[n] = s.opt; else m.options.push(s.opt);
    s.view = 'main';
  } else if (a === 'odel') {
    m.options = m.options.filter((o) => o.id !== s.opt?.id);
    s.view = 'main';
  }
  return refresh();
}

/* ----------------------------- Utilisation ----------------------------- */
// action : 'toggle' | 'give' | 'take'. Retourne le texte à afficher au membre.
async function apply(member, menu, picked, action) {
  const has = (r) => member.roles.cache.has(r);
  if (menu.required.length && !menu.required.some(has)) return 'Il te faut un des rôles demandés pour utiliser ce menu.';
  if (menu.forbidden.some(has)) return 'Un de tes rôles t’empêche d’utiliser ce menu.';
  const add = new Set();
  const remove = new Set();
  for (const o of picked) {
    if (!usable(member.guild.roles.cache.get(o.roleId))) return 'Je ne peux plus gérer ce rôle : préviens un administrateur.';
    if (action === 'take' || (action === 'toggle' && has(o.roleId))) { if (has(o.roleId)) remove.add(o.roleId); }
    else if (!has(o.roleId)) add.add(o.roleId);
  }
  if (!menu.multiple && add.size) for (const o of menu.options) if (has(o.roleId) && !add.has(o.roleId)) remove.add(o.roleId);
  if (remove.size) await member.roles.remove([...remove], 'Rolemenu');
  if (add.size) await member.roles.add([...add], 'Rolemenu');
  const list = (set) => [...set].map((r) => `<@&${r}>`).join(', ');
  const out = [];
  if (add.size) out.push(`Tu as reçu le rôle ${list(add)}`);
  if (remove.size) out.push(`Tu n’as plus le rôle ${list(remove)}`);
  return out.join('\n') || 'Aucun changement.';
}

async function onInteraction(i) {
  if (i.customId.startsWith('rmb_')) return onBuilder(i);
  const menu = data(i.guild.id).menus[i.message.id];
  if (!menu) return i.reply(ephemeral('Ce menu de rôles n’est plus actif.'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const ids = i.isButton() ? [i.customId.split(':')[1]] : i.values;
  const picked = menu.options.filter((o) => ids.includes(o.id));
  const text = await apply(i.member, menu, picked, menu.style).catch(() => 'Impossible de modifier tes rôles.');
  if (!i.isButton()) i.message.edit({ components: i.message.components, allowedMentions: NONE }).catch(() => {});
  return i.editReply(note(text));
}

async function onReaction(reaction, user, added) {
  if (user.bot) return;
  const msg = reaction.message;
  if (!msg.guildId) return;
  const menu = store.peek(msg.guildId, KEY)?.menus?.[msg.id];
  if (!menu || menu.type !== 'reaction') return;
  if (!added && menu.style !== 'toggle') return;
  const key = (reaction.emoji.id || reaction.emoji.name).replace(/\uFE0F/g, '');
  const opt = menu.options.find((o) => emojiKey(o.emoji) === key);
  if (!opt) return;
  const guild = reaction.client.guilds.cache.get(msg.guildId);
  const member = await guild?.members.fetch(user.id).catch(() => null);
  if (!member) return;
  const action = menu.style === 'toggle' ? (added ? 'give' : 'take') : menu.style;
  await apply(member, menu, [opt], action).catch((e) => console.error('[rolemenu]', e));
}

module.exports = { open, onInteraction, onReaction };
