const {
  Client, GatewayIntentBits, Partials, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ContainerBuilder, SectionBuilder,
  TextDisplayBuilder, ThumbnailBuilder, SeparatorBuilder, SeparatorSpacingSize, MediaGalleryBuilder,
  MediaGalleryItemBuilder, AttachmentBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  LabelBuilder, FileUploadBuilder, RadioGroupBuilder, RadioGroupOptionBuilder, PermissionFlagsBits,
} = require('discord.js');
const botconfig = require('./botconfig');
const soutien = require('./soutien');
const joinsettings = require('./joinsettings');
const honeypot = require('./honeypot');
const prison = require('./prison');
const permissions = require('./permissions');
const ghostping = require('./ghostping');
const tickets = require('./tickets');
const ticketrun = require('./ticketrun');
const giveaway = require('./giveaway');
const giveawayPanel = require('./giveawaypanel');
const prefixCmds = require('./prefix');
const owners = require('./owners');
const ownerCommand = require('./ownercommand');
const buyers = require('./buyers');
const buyerCommand = require('./buyercommand');
const ownerMod = require('./owner');
const globalcfg = require('./globalcfg');
const config = {
  get prefix() { return ownerMod.globalPrefix(); },
  get owners() { return owners.list(); },
  get buyers() { return buyers.list().map((b) => b.id); },
  get helpGif() { return botconfig.get().helpGif || 'https://cdn.discordapp.com/attachments/1578892083337371791/1583908655483588729/DE830C9B-6A91-4CF8-A037-659B5A510D0E.gif?ex=6b281963&is=6b26c7e3&hm=ee8cdb92b4cf0609b68c226586e6d2a4c015087013d913cd23a6520f25b4a064&'; },
};

const MAX_ITEMS = 25;
const MAX_REAL = 40;
const OVERHEAD = 11;
const MAX_TEXT = 4000;
const sessions = new Map();

const newState = (userId) => ({ userId, items: [], color: null, spoiler: false });

function realCount(items) {
  return items.reduce((n, it) => {
    if (it.type === 'section') return n + 3;
    if (it.type === 'sectionButton') return n + (it.text ? 3 : 2);
    if (it.type === 'image') return n + 2;
    return n + 1;
  }, 0);
}

function textLength(items) {
  return items.reduce((n, it) => n + (it.text ? it.text.length : 0), 0);
}

function checkLimits(items) {
  if (items.length > MAX_ITEMS) return `Limite de ${MAX_ITEMS} composants atteinte.`;
  if (realCount(items) + OVERHEAD > MAX_REAL) return 'Limite de composants Discord atteinte pour ce message.';
  if (textLength(items) > MAX_TEXT - 40) return `Limite de ${MAX_TEXT} caractères de texte atteinte pour ce message.`;
  return null;
}

function parseEmoji(str) {
  if (!str) return null;
  const s = str.trim();
  const custom = s.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) return { animated: !!custom[1], name: custom[2], id: custom[3] };
  if (/^\p{Extended_Pictographic}/u.test(s)) return { name: s };
  return false;
}

function parseUrl(str) {
  let s = str.trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}

function parseColor(str) {
  const m = str.trim().replace(/^#|^0x/i, '');
  return /^[0-9a-f]{6}$/i.test(m) ? parseInt(m, 16) : null;
}

const extOf = (name = '') => (name.match(/\.(png|jpe?g|gif|webp)$/i)?.[1] || 'png').toLowerCase();

function linkButton(it) {
  const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(it.url);
  if (it.emoji) b.setEmoji(it.emoji);
  if (it.label) b.setLabel(it.label.slice(0, 80));
  else if (!it.emoji) b.setLabel('Lien');
  return b;
}

function buildContainer(state, { final = false, counter = true } = {}) {
  const files = [];
  const mediaUrl = (m) => {
    if (!final) return m.url;
    const name = `img_${files.length}.${extOf(m.name)}`;
    files.push({ name, url: m.url });
    return `attachment://${name}`;
  };

  const c = new ContainerBuilder();
  if (state.color !== null) c.setAccentColor(state.color);
  if (state.spoiler) c.setSpoiler(true);

  for (const it of state.items) {
    switch (it.type) {
      case 'section':
        c.addSectionComponents(
          new SectionBuilder()
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(it.text))
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(mediaUrl(it.media))),
        );
        break;
      case 'sectionButton':
        if (it.text) {
          c.addSectionComponents(
            new SectionBuilder()
              .addTextDisplayComponents(new TextDisplayBuilder().setContent(it.text))
              .setButtonAccessory(linkButton(it)),
          );
        } else {
          c.addActionRowComponents(new ActionRowBuilder().addComponents(linkButton(it)));
        }
        break;
      case 'separator':
        c.addSeparatorComponents(
          new SeparatorBuilder()
            .setSpacing(it.large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small)
            .setDivider(it.divider),
        );
        break;
      case 'text':
        c.addTextDisplayComponents(new TextDisplayBuilder().setContent(it.text));
        break;
      case 'image':
        c.addMediaGalleryComponents(
          new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(mediaUrl(it.media))),
        );
        break;
    }
  }

  if (counter) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${state.items.length}/${MAX_ITEMS} composants utilisés`));
  return { container: c, files };
}

function renderBuilder(state) {
  const { container } = buildContainer(state, { counter: true });
  const empty = state.items.length === 0;

  const menu = new StringSelectMenuBuilder()
    .setCustomId('ctn_menu')
    .setPlaceholder('Sélectionnez une option')
    .addOptions(
      new StringSelectMenuOptionBuilder().setLabel('» Actualiser le sélecteur').setValue('refresh').setEmoji('🔄'),
      new StringSelectMenuOptionBuilder().setLabel('Ajouter une section').setValue('section').setEmoji('🏠'),
      new StringSelectMenuOptionBuilder().setLabel('Ajouter un bouton').setValue('button').setEmoji('⚪'),
      new StringSelectMenuOptionBuilder().setLabel('Ajouter un séparateur').setValue('separator').setEmoji('➖'),
      new StringSelectMenuOptionBuilder().setLabel('Ajouter un texte').setValue('text').setEmoji('💬'),
      new StringSelectMenuOptionBuilder().setLabel('Ajouter une image').setValue('image').setEmoji('🖼️'),
      new StringSelectMenuOptionBuilder().setLabel('Modifier la couleur').setValue('color').setEmoji('🎨'),
      new StringSelectMenuOptionBuilder().setLabel('Modifier le spoiler').setValue('spoiler').setEmoji('🙈'),
      new StringSelectMenuOptionBuilder().setLabel('Copier un container').setValue('copy').setEmoji('📋'),
    );

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ctn_valider').setLabel('Valider').setStyle(ButtonStyle.Success).setDisabled(empty),
    new ButtonBuilder().setCustomId('ctn_retirer').setLabel('Retirer le dernier component').setStyle(ButtonStyle.Danger).setDisabled(empty),
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ctn_annuler').setLabel('Annuler').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('ctn_reset').setEmoji('🗑️').setStyle(ButtonStyle.Secondary),
  );

  return {
    components: [container, new ActionRowBuilder().addComponents(menu), row1, row2],
    flags: MessageFlags.IsComponentsV2,
  };
}

const textInput = (id, style, required, extra = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setStyle(style).setRequired(required);
  if (extra.max) t.setMaxLength(extra.max);
  if (extra.placeholder) t.setPlaceholder(extra.placeholder);
  return t;
};
const label = (text) => new LabelBuilder().setLabel(text);
const fileUpload = (id) => new FileUploadBuilder().setCustomId(id).setMinValues(1).setMaxValues(1).setRequired(true);

function radio(id, options) {
  const g = new RadioGroupBuilder().setCustomId(id).setRequired(true);
  g.addOptions(...options.map(([value, lbl, desc]) =>
    new RadioGroupOptionBuilder().setValue(value).setLabel(lbl).setDescription(desc)));
  return g;
}

const MODALS = {
  section: () => new ModalBuilder().setCustomId('ctn_modal_section').setTitle('Ajouter une section').addLabelComponents(
    label('Texte de la section').setTextInputComponent(textInput('text', TextInputStyle.Paragraph, true, { max: 4000, placeholder: 'Entrez votre texte...' })),
    label('Ajouter un thumbnail').setFileUploadComponent(fileUpload('thumb')),
  ),
  button: () => new ModalBuilder().setCustomId('ctn_modal_button').setTitle('Ajouter une section bouton').addLabelComponents(
    label('Texte section (vide pour bouton classique)').setTextInputComponent(textInput('text', TextInputStyle.Paragraph, false, { max: 4000 })),
    label('Nom bouton').setTextInputComponent(textInput('name', TextInputStyle.Short, false, { max: 80 })),
    label('Lien bouton').setTextInputComponent(textInput('url', TextInputStyle.Short, true, { max: 512, placeholder: 'https://discord.gg/...' })),
    label('Emoji bouton').setTextInputComponent(textInput('emoji', TextInputStyle.Short, false, { max: 64 })),
  ),
  separator: () => new ModalBuilder().setCustomId('ctn_modal_separator').setTitle('Ajouter un séparateur').addLabelComponents(
    label('Choix du séparateur').setRadioGroupComponent(radio('size', [
      ['small', 'Petit', 'Un séparateur discret'],
      ['large', 'Grand', 'Un séparateur plus large'],
    ])),
    label('Choix de ligne visible').setRadioGroupComponent(radio('line', [
      ['visible', 'Visible', 'La ligne sera affichée'],
      ['invisible', 'Invisible', 'La ligne sera masquée'],
    ])),
  ),
  text: () => new ModalBuilder().setCustomId('ctn_modal_text').setTitle('Ajouter un texte').addLabelComponents(
    label('Texte').setTextInputComponent(textInput('text', TextInputStyle.Paragraph, true, { max: 4000, placeholder: 'Entrez votre texte...' })),
  ),
  image: () => new ModalBuilder().setCustomId('ctn_modal_image').setTitle('Ajouter une image').addLabelComponents(
    label('Image').setFileUploadComponent(fileUpload('image')),
  ),
  color: () => new ModalBuilder().setCustomId('ctn_modal_color').setTitle('Modifier la couleur').addLabelComponents(
    label('Couleur hexadécimale (vide pour retirer)').setTextInputComponent(textInput('color', TextInputStyle.Short, false, { max: 7, placeholder: '#5865F2' })),
  ),
  copy: () => new ModalBuilder().setCustomId('ctn_modal_copy').setTitle('Copier un container').addLabelComponents(
    label('ID du message (même salon)').setTextInputComponent(textInput('id', TextInputStyle.Short, true, { max: 25, placeholder: '123456789012345678' })),
  ),
};

function readImage(fields, id) {
  const file = fields.getUploadedFiles(id)?.first();
  if (!file) return { error: 'Aucun fichier reçu.' };
  if (file.contentType && !file.contentType.startsWith('image/')) return { error: 'Le fichier doit être une image (png, jpg, gif, webp).' };
  return { media: { url: file.url, name: file.name } };
}

function convertContainer(raw) {
  const out = { items: [], color: raw.accent_color ?? null, spoiler: !!raw.spoiler };
  const toEmoji = (e) => (e ? (e.id ? { id: e.id, name: e.name, animated: !!e.animated } : { name: e.name }) : null);
  const btn = (b, text) => ({ type: 'sectionButton', text, label: b.label || '', url: b.url, emoji: toEmoji(b.emoji) });

  for (const c of raw.components || []) {
    if (c.type === 10) out.items.push({ type: 'text', text: c.content });
    else if (c.type === 14) out.items.push({ type: 'separator', large: c.spacing === 2, divider: c.divider !== false });
    else if (c.type === 12) for (const i of c.items || []) out.items.push({ type: 'image', media: { url: i.media.url, name: 'image.png' } });
    else if (c.type === 9) {
      const text = (c.components || []).map((t) => t.content).join('\n');
      if (c.accessory?.type === 11) out.items.push({ type: 'section', text, media: { url: c.accessory.media.url, name: 'thumb.png' } });
      else if (c.accessory?.type === 2 && c.accessory.url) out.items.push(btn(c.accessory, text));
      else out.items.push({ type: 'text', text });
    } else if (c.type === 1) {
      for (const b of c.components || []) if (b.type === 2 && b.url) out.items.push(btn(b, ''));
    }
  }
  return out;
}


const HELP_CATEGORIES = {
  home: {
    label: 'Home',
    description: 'Accueil et présentation des catégories',
    home: true,
    commands: [],
  },
  informations: {
    label: 'Informations',
    description: 'Commandes d\'information',
    commands: [
      { name: '+help', desc: 'Affiche la liste des commandes' },
      { name: '/mybot', desc: 'Affiche les informations du bot et de l\'abonnement (commande slash)' },
      { name: '+owner [list/add/remove/clear] [@membre]', desc: 'Gère les owners du bot (accès total aux commandes et protections)' },
      { name: '+buyer', desc: 'Liste les buyers du bot (owners et buyers)' },
      { name: '+buyeradd <@membre> [note]', desc: 'Ajoute un buyer (owners)' },
      { name: '+buyeradd <@membre> [note]', desc: 'Ajoute un buyer (owners)' },
    ],
  },
};
