// +msgrole : un rolemenu à part, avec une image ou un GIF en haut. Indépendant de +rolemenu (ses propres réglages et boutons).
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, ChannelSelectMenuBuilder, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ModalBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder, LabelBuilder, ChannelType, MessageFlags, PermissionFlagsBits: P,
} = require('discord.js');
const store = require('./store');
const owners = require('./owners');
const buyers = require('./buyers');
const T = require('./ticketdata');
const { containerFrom } = require('./tickets');
const { td, sep, V2, ephemeral, short, paragraph, modal, radio, parseUrl, brut, ContainerBuilder } = require('./ui');

const KEY = 'msgrole';
const MAX_COST = 25;
const NONE = { parse: [] };
const sessions = new Map(); // id du message -> { view, opt, isNew }
const DANGEROUS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageWebhooks, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageMessages, P.MentionEveryone];

const blank = () => ({ multiple: true, channelId: null, mode: 'auto', messageId: null, type: 'buttons', style: 'toggle', required: [], forbidden: [], container: [], options: [], image: '' });
// L'image (+msgrole) en haut du message du rolemenu.
const gallery = (url) => new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url));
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
const btn = (id, label, style = ButtonStyle.Secondary, emoji) => {
  const b = new ButtonBuilder().setCustomId(id).setStyle(style);
  if (label) b.setLabel(label);
  if (emoji) b.setEmoji(emoji);
  return b;
};
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const section = (text, button) => new SectionBuilder().addTextDisplayComponents(td(text)).setButtonAccessory(button);
const emojiKey = (e) => (e.match(/:(\d+)>$/)?.[1] || e).replace(/\uFE0F/g, '');

// Un rôle donnable : sous le bot, non géré, sans permission sensible
const usable = (role) => !!role && role.id !== role.guild.id && !role.managed && role.editable && !role.permissions.any(DANGEROUS);

function roleSelect(id, guild, ids) {
  const m = new RoleSelectMenuBuilder().setCustomId(id).setPlaceholder('Fais un choix').setMinValues(0).setMaxValues(25);
  const valid = ids.filter((r) => guild.roles.cache.has(r));
  if (valid.length) m.setDefaultRoles(valid);
  return row(m);
}

/* ------------------------------- Panel public ------------------------------- */
function menuRows(m) {
  if (m.type === 'reaction') return [];
  if (m.type === 'select') {
    const s = new StringSelectMenuBuilder().setCustomId('mr_pick').setPlaceholder('Choisis un rôle')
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
      btn(`mr_use:${o.id}`, o.text || (o.emoji ? null : 'Rôle'), T.COLORS[o.color].style, o.emoji)))));
  }
  return rows;
}

// +msgrole envoie un message classique, sans container : l'image (en pièce jointe) puis les boutons ou le sélecteur.
function autoPayload(m) {
  const p = { components: menuRows(m), allowedMentions: NONE };
  if (m.image) p.files = [{ attachment: m.image, name: /\.gif(\?|$)/i.test(m.image) ? 'image.gif' : 'image.png' }];
  else p.content = m.options.map((o) => `${o.emoji ? o.emoji + ' ' : ''}<@&${o.roleId}>`).join('\n') || 'Choisis un rôle';
  return p;
}

async function publish(i) {
  const d = data(i.guild.id);
  const m = d.draft;
  const fail = (t) => i.editReply({ components: [new ContainerBuilder().addTextDisplayComponents(td(t))], flags: V2, allowedMentions: NONE });
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  if (!m.options.length) return fail('Ajoute au moins une option avant de valider.');
  if (m.options.some((o) => !usable(i.guild.roles.cache.get(o.roleId)))) return fail('Un des rôles n\'est plus donnable (supprimé, au-dessus du bot ou avec une permission sensible).');
  if (m.type === 'reaction') {
    const keys = m.options.map((o) => o.emoji && emojiKey(o.emoji));
    if (keys.some((k) => !k) || new Set(keys).size !== keys.length) return fail('En mode Réaction, chaque option doit avoir un emoji différent.');
    if (keys.length > 20) return fail('Maximum 20 réactions par message.');
  }
  const channel = i.guild.channels.cache.get(m.channelId || i.channelId);
  if (!channel?.isTextBased()) return fail('Salon invalide.');
  try {
    let sent;
    if (m.mode === 'message') {
      const msg = await channel.messages.fetch(m.messageId).catch(() => null);
      if (!msg) return fail('Message introuvable dans le salon choisi.');
      if (msg.author.id !== i.client.user.id && m.type !== 'reaction') return fail('Je ne peux ajouter des boutons qu\'à mes propres messages.');
      if (msg.author.id === i.client.user.id) {
        const keep = msg.components.map((c) => c.toJSON()).filter((c) => !/"custom_id":"mr_/.test(JSON.stringify(c)));
        sent = await msg.edit({ components: [...keep, ...menuRows(m)], allowedMentions: NONE });
      } else sent = msg;
    } else sent = await channel.send(autoPayload(m));
    if (m.type === 'reaction') for (const o of m.options) await sent.react(o.emoji);
    d.menus[sent.id] = structuredClone(m);
    store.save();
    return i.editReply({ components: [new ContainerBuilder().addTextDisplayComponents(td('Rolemenu créé'))], flags: V2, allowedMentions: NONE });
  } catch (e) {
    return fail(`Impossible d'envoyer le rolemenu : ${e.message}`);
  }
}

/* --------------------------------- Builder --------------------------------- */
function renderMain(guild, uid) {
  const m = data(guild.id).draft;
  const id = (a) => `mrb_${a}:${uid}`;
  const pick = (a, label, on) => btn(id(a), label, on ? ButtonStyle.Primary : ButtonStyle.Secondary);
  const channel = new ChannelSelectMenuBuilder().setCustomId(id('channel')).setPlaceholder('Salon du rolemenu')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1);
  if (m.channelId && guild.channels.cache.has(m.channelId)) channel.setDefaultChannels(m.channelId);
  const opts = new StringSelectMenuBuilder().setCustomId(id('opts')).setPlaceholder('Modifier une option').setDisabled(!m.options.length);
  opts.addOptions(m.options.length
    ? m.options.map((o) => {
      const x = new StringSelectMenuOptionBuilder().setValue(o.id).setLabel((o.text || guild.roles.cache.get(o.roleId)?.name || 'Rôle').slice(0, 100));
      if (o.emoji) x.setEmoji(o.emoji);
      return x;
    })
    : [new StringSelectMenuOptionBuilder().setValue('none').setLabel('Aucune option')]);
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## Paramètres du rolemenu'))
    .addSectionComponents(section(`**Image en haut du message**\n${m.image ? '[image choisie](' + m.image + ')' : 'Aucune'}`, btn(id('img'), 'Changer', ButtonStyle.Secondary)))
    .addSectionComponents(section('**Multiples rôles**', btn(id('multi'), m.multiple ? 'Oui' : 'Non', m.multiple ? ButtonStyle.Success : ButtonStyle.Danger)))
    .addTextDisplayComponents(td('**Message**'))
    .addActionRowComponents(row(channel))
    .addActionRowComponents(row(pick('msg', 'Choisir le message du panel', m.mode === 'message')))
    .addActionRowComponents(row(pick('auto', 'Envoyer l’image avec les options', m.mode !== 'message')))
    .addTextDisplayComponents(td('**Type**'))
    .addActionRowComponents(row(pick('type_buttons', 'Boutons', m.type === 'buttons'), pick('type_select', 'Sélecteur', m.type === 'select'), pick('type_reaction', 'Réaction', m.type === 'reaction')))
    .addTextDisplayComponents(td('**Style**'))
    .addActionRowComponents(row(pick('style_toggle', 'Donner/Retirer', m.style === 'toggle'), pick('style_give', 'Donner', m.style === 'give'), pick('style_take', 'Retirer', m.style === 'take')))
    .addTextDisplayComponents(td('**Rôles requis**'))
    .addActionRowComponents(roleSelect(id('req'), guild, m.required))
    .addTextDisplayComponents(td('**Rôles interdits**'))
    .addActionRowComponents(roleSelect(id('forb'), guild, m.forbidden))
    .addTextDisplayComponents(td('**Options**'))
    .addActionRowComponents(row(opts))
    .addActionRowComponents(row(btn(id('validate'), 'Valider', ButtonStyle.Success), btn(id('addopt'), 'Ajouter une option', ButtonStyle.Primary).setDisabled(m.options.length >= 25)))
    .addActionRowComponents(row(btn(id('reset'), 'Tout réinitialiser', ButtonStyle.Secondary)));
  return { components: [c], flags: V2, allowedMentions: NONE };
}

function renderOption(uid, sess) {
  const o = sess.opt;
  const id = (a) => `mrb_${a}:${uid}`;
  const line = (label, value, action) => section(`**${label}**\n${value}`, btn(id(action), 'Modifier', ButtonStyle.Secondary));
  const c = new ContainerBuilder()
    .addSectionComponents(section('## Paramètres d\'option', btn(id('oreset'), 'Réinitialiser', ButtonStyle.Secondary)))
    .addSectionComponents(line('Rôle cible', o.roleId ? `<@&${o.roleId}>` : 'Aucun', 'orole'))
    .addSectionComponents(line('Texte *(bouton & sélecteur)*', o.text || 'Aucun', 'otext'))
    .addSectionComponents(line('Description *(sélecteur seulement)*', o.description || 'Aucune description', 'odesc'))
    .addSectionComponents(line('Emoji', o.emoji || 'Aucun', 'oemoji'))
    .addSectionComponents(line('Couleur *(bouton seulement)*', T.COLORS[o.color].label, 'ocolor'))
    .addActionRowComponents(row(btn(id('osave'), 'Valider l\'option', ButtonStyle.Success).setDisabled(!o.roleId)))
    .addActionRowComponents(row(btn(id('odel'), 'Supprimer l\'option', ButtonStyle.Secondary).setDisabled(sess.isNew), btn(id('oback'), 'Retour', ButtonStyle.Secondary)));
  return { components: [c], flags: V2, allowedMentions: NONE };
}

function renderContainer(guild, uid) {
  const items = data(guild.id).draft.container;
  const id = (a) => `mrb_${a}:${uid}`;
  const preview = containerFrom(items).addSeparatorComponents(sep()).addTextDisplayComponents(td(`-# ${costOf(items)}/${MAX_COST} composants utilisés`));
  const add = (value, label) => new StringSelectMenuOptionBuilder().setValue(value).setLabel(label);
  const menu = new StringSelectMenuBuilder().setCustomId(id('csel')).setPlaceholder('Sélectionnez une option').addOptions(
    add('section', 'Ajouter une section'), add('button', 'Ajouter un bouton (lien)'),
    add('sep', 'Ajouter un séparateur'), add('text', 'Ajouter un texte'));
  return {
    components: [preview, row(menu), row(
      btn(id('cundo'), 'Retirer le dernier', ButtonStyle.Danger).setDisabled(!items.length),
      btn(id('cclear'), 'Tout vider', ButtonStyle.Secondary).setDisabled(!items.length),
      btn(id('cback'), 'Retour au panel', ButtonStyle.Primary))],
    flags: V2,
    allowedMentions: NONE,
  };
}

const render = (guild, uid, s) => (s.view === 'option' ? renderOption(uid, s) : s.view === 'container' ? renderContainer(guild, uid) : renderMain(guild, uid));

// +msgrole : demande d'abord l'image (fichier joint ou lien), puis ouvre le même panneau que +rolemenu.
async function openWithImage(message) {
  const ask = await message.channel.send({ components: [require('./ui').card(0x5865F2, ['## Rolemenu avec image', 'Envoie l’image ou le GIF dans ce salon (fichier joint ou lien https). Tu as 2 minutes.', '-', '-# Écris « non » pour continuer sans image.'])], flags: V2, allowedMentions: NONE }).catch(() => null);
  const got = await message.channel.awaitMessages({ filter: (x) => x.author.id === message.author.id, max: 1, time: 120_000 }).catch(() => null);
  const reply = got?.first();
  const d = data(message.guild.id);
  if (!reply) { ask?.delete().catch(() => {}); return message.channel.send({ components: [new ContainerBuilder().addTextDisplayComponents(td('Temps écoulé : relance `+msgrole`.'))], flags: V2, allowedMentions: NONE }).catch(() => {}); }
  const att = reply.attachments.find((a) => a.contentType?.startsWith('image/'));
  const url = att?.url || (reply.content.match(/https:\/\/\S+/) || [])[0] || '';
  d.draft.image = /^non$/i.test(reply.content.trim()) ? '' : url;
  if (!d.draft.image && !/^non$/i.test(reply.content.trim())) return message.channel.send({ components: [new ContainerBuilder().addTextDisplayComponents(td('Je n’ai pas trouvé d’image dans ton message : relance `+msgrole`.'))], flags: V2, allowedMentions: NONE }).catch(() => {});
  store.save();
  ask?.delete().catch(() => {});
  return open(message);
}

async function open(message) {
  const sent = await message.channel.send(renderMain(message.guild, message.author.id)).catch((e) => console.error('[+rolemenu]', e));
  if (sent) sessions.set(sent.id, { view: 'main' });
}

const TITLE = 'Rolemenu Builder';
const form = (name, label, input) => modal(`mrb_m_${name}`, TITLE, [[label, input]]);
const modals = {
  img: (m) => form('img', 'Lien de l’image ou du GIF (vide pour retirer)', short('v', false, { max: 500, placeholder: 'https://…', value: m.image || '' })),
  msg: () => form('msg', 'ID du message', short('v', true, { max: 25, placeholder: 'Exemple : 1232287527998849125' })),
  orole: () => new ModalBuilder().setCustomId('mrb_m_orole').setTitle(TITLE).addLabelComponents(
    new LabelBuilder().setLabel('Rôle cible').setRoleSelectMenuComponent(new RoleSelectMenuBuilder().setCustomId('v').setPlaceholder('Sélectionne un rôle cible').setRequired(true))),
  otext: (o) => form('otext', 'Texte (vide pour retirer)', short('v', false, { max: 80, value: o.text })),
  odesc: (o) => form('odesc', 'Description (vide pour retirer)', short('v', false, { max: 100, value: o.description })),
  oemoji: (o) => form('oemoji', 'Emoji (vide pour retirer)', short('v', false, { max: 60, placeholder: 'Exemple : 💬', value: o.emoji })),
  ocolor: () => form('ocolor', 'Couleur du bouton', radio('v', Object.entries(T.COLORS).map(([k, v]) => [k, v.label, `Bouton ${v.label.toLowerCase()}`]))),
  ctext: () => form('ctext', 'Texte', paragraph('text', true, { max: 2000 })),
  csection: () => modal('mrb_m_csection', 'Ajouter une section', [['Texte', paragraph('text', true, { max: 1000 })], ['Texte du bouton', short('label', true, { max: 80 })], ['Lien', short('url', true, { max: 512 })]]),
  cbutton: () => modal('mrb_m_cbutton', 'Ajouter un bouton', [['Texte du bouton', short('label', true, { max: 80 })], ['Lien', short('url', true, { max: 512 })]]),
  csep: () => modal('mrb_m_csep', 'Ajouter un séparateur', [
    ['Taille', radio('size', [['small', 'Petit', 'Discret'], ['large', 'Grand', 'Large']])],
    ['Ligne', radio('line', [['visible', 'Visible', 'Ligne affichée'], ['invisible', 'Invisible', 'Ligne masquée']])]]),
};

async function onBuilder(i) {
  const [head, uid] = i.customId.split(':');
  const a = head.slice(4);
  if (i.user.id !== uid) return i.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  const s = sessions.get(i.message?.id);
  if (!s) return i.reply(ephemeral('Session expirée, relance +rolemenu.'));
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
      return i.followUp(ephemeral('Discord a refusé un emoji : les emojis des options ont été retirés, remets-les.'));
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
    if (a.startsWith('m_o') && !s.opt) return err('Session expirée.');
    switch (a) {
      case 'm_img':
        if (v() && !/^https:\/\/\S+$/i.test(v())) return err('Le lien doit commencer par https://');
        m.image = v(); return refresh();
      case 'm_msg':
        if (!/^\d{17,20}$/.test(v())) return err('ID invalide.');
        m.messageId = v(); m.mode = 'message'; return refresh();
      case 'm_orole': {
        const role = guild.roles.cache.get(f.getSelectedRoles('v').first()?.id);
        if (!usable(role)) return err('Rôle refusé : il doit être sous le rôle du bot, non géré par une intégration et sans permission sensible.');
        const boss = uid === guild.ownerId || owners.isOwner(uid) || buyers.isBuyer(uid);
        if (!boss && role.position >= i.member.roles.highest.position) return err('Ce rôle est au-dessus ou égal à ton rôle le plus haut.');
        if (m.options.some((o) => o.roleId === role.id && o.id !== s.opt.id)) return err('Ce rôle est déjà dans le menu.');
        s.opt.roleId = role.id; return refresh();
      }
      case 'm_otext': s.opt.text = v(); return refresh();
      case 'm_odesc': s.opt.description = v(); return refresh();
      case 'm_oemoji':
        if (v() && !T.fixEmoji(v())) return err('Emoji invalide.');
        s.opt.emoji = v() ? T.fixEmoji(v()) : null; return refresh();
      case 'm_ocolor': s.opt.color = f.getRadioGroup('v'); return refresh();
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
    else if (a === 'csel') return show(modals[`c${x[0]}`]());
    else if (a === 'opts') {
      const o = m.options.find((y) => y.id === x[0]);
      if (!o) return err('Option introuvable.');
      s.opt = { ...o }; s.isNew = false; s.view = 'option';
    }
    return refresh();
  }

  if (a.startsWith('type_')) m.type = a.slice(5);
  else if (a.startsWith('style_')) m.style = a.slice(6);
  else if (a === 'img') return show(modals.img(m));
  else if (a === 'msg') return show(modals.msg());
  else if (['orole', 'otext', 'odesc', 'oemoji', 'ocolor'].includes(a)) return s.opt ? show(modals[a](s.opt)) : err('Session expirée.');
  else if (a === 'validate') return publish(i);
  else if (a === 'multi') m.multiple = !m.multiple;
  else if (a === 'auto') m.mode = 'auto';
  else if (a === 'cont') { m.mode = 'container'; s.view = 'container'; }
  else if (a === 'cundo') m.container.pop();
  else if (a === 'cclear') m.container = [];
  else if (a === 'cback' || a === 'oback') s.view = 'main';
  else if (a === 'reset') d.draft = blank();
  else if (a === 'addopt' || a === 'oreset') {
    const keepId = a === 'oreset' ? s.opt?.id : null;
    s.opt = { id: keepId || Date.now().toString(36), roleId: null, text: '', description: '', emoji: null, color: 'grey' };
    if (a === 'addopt') s.isNew = true;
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
  if (menu.required.length && !menu.required.some(has)) return 'Il te manque un rôle requis pour utiliser ce menu.';
  if (menu.forbidden.some(has)) return 'Un de tes rôles t\'interdit d\'utiliser ce menu.';
  const add = new Set();
  const remove = new Set();
  for (const o of picked) {
    if (!usable(member.guild.roles.cache.get(o.roleId))) return 'Ce rôle ne peut plus être géré, préviens un administrateur.';
    if (action === 'take' || (action === 'toggle' && has(o.roleId))) { if (has(o.roleId)) remove.add(o.roleId); }
    else if (!has(o.roleId)) add.add(o.roleId);
  }
  if (!menu.multiple && add.size) for (const o of menu.options) if (has(o.roleId) && !add.has(o.roleId)) remove.add(o.roleId);
  if (remove.size) await member.roles.remove([...remove], 'Rolemenu');
  if (add.size) await member.roles.add([...add], 'Rolemenu');
  const list = (set) => [...set].map((r) => `<@&${r}>`).join(', ');
  const out = [];
  if (add.size) out.push(`Vous avez reçu le rôle ${list(add)}`);
  if (remove.size) out.push(`Vous avez perdu le rôle ${list(remove)}`);
  return out.join('\n') || 'Aucun changement.';
}

async function onInteraction(i) {
  if (i.customId.startsWith('mrb_')) return onBuilder(i);
  const menu = data(i.guild.id).menus[i.message.id];
  if (!menu) return i.reply(ephemeral('Ce rolemenu n\'est plus actif.'));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const ids = i.isButton() ? [i.customId.split(':')[1]] : i.values;
  const picked = menu.options.filter((o) => ids.includes(o.id));
  const text = await apply(i.member, menu, picked, menu.style).catch(() => 'Impossible de modifier tes rôles.');
  if (!i.isButton()) i.message.edit({ components: i.message.components, allowedMentions: NONE }).catch(() => {});
  return i.editReply({ components: [new ContainerBuilder().addTextDisplayComponents(td(text))], flags: V2, allowedMentions: NONE });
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

module.exports = { open, openWithImage, onInteraction, onReaction, _test: { autoPayload } };
