const { MediaGalleryBuilder, MediaGalleryItemBuilder } = require('discord.js');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle, LabelBuilder, RadioGroupBuilder, RadioGroupOptionBuilder, StringSelectMenuBuilder,
} = require('discord.js');

// Discord refuse plus de 4000 caractères de texte par message : une liste trop longue est coupée à la fin d'une ligne.
function cut(text, max = 4000) {
  const t = String(text);
  if (t.length <= max) return t;
  const end = t.lastIndexOf('\n', max - 2);
  return `${t.slice(0, end > max / 2 ? end : max - 2)}\n…`;
}
const td = (content) => new TextDisplayBuilder().setContent(typeof content === 'string' ? cut(content) : content);
const sep = (large = false, divider = true) =>
  new SeparatorBuilder().setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small).setDivider(divider);

const V2 = MessageFlags.IsComponentsV2;
const ephemeral = (content) => ({ components: [card(null, [content])], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

function input(id, style, required, { max, min, placeholder, value } = {}) {
  const t = new TextInputBuilder().setCustomId(id).setStyle(style).setRequired(required);
  if (max) t.setMaxLength(max);
  if (min !== undefined) t.setMinLength(min);
  if (placeholder) t.setPlaceholder(placeholder.slice(0, 100));
  if (value) t.setValue(String(value).slice(0, max || 4000));
  return t;
}
const short = (id, required, opts) => input(id, TextInputStyle.Short, required, opts);
const paragraph = (id, required, opts) => input(id, TextInputStyle.Paragraph, required, opts);

function modal(customId, title, rows) {
  const m = new ModalBuilder().setCustomId(customId).setTitle(title.slice(0, 45));
  for (const [lbl, comp] of rows) {
    const l = new LabelBuilder().setLabel(lbl.slice(0, 45));
    if (comp instanceof RadioGroupBuilder) l.setRadioGroupComponent(comp);
    else if (comp instanceof StringSelectMenuBuilder) l.setStringSelectMenuComponent(comp);
    else l.setTextInputComponent(comp);
    m.addLabelComponents(l);
  }
  return m;
}

function radio(id, options) {
  const g = new RadioGroupBuilder().setCustomId(id).setRequired(true);
  g.addOptions(...options.map(([value, lbl, desc]) =>
    new RadioGroupOptionBuilder().setValue(value).setLabel(lbl).setDescription(desc)));
  return g;
}

function parseUrl(str) {
  let s = (str || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}

function parseColor(str) {
  const m = (str || '').trim().replace(/^#|^0x/i, '');
  return /^[0-9a-f]{6}$/i.test(m) ? parseInt(m, 16) : null;
}

// Même présentation que le reste du bot : titre avec icône, trait, texte, (boutons), puis trait et note en bas.
const PALETTE = [0x5865F2, 0x57F287, 0xED4245, 0xFEE75C, 0x99AAB5];
function snap(c) {
  if (c == null) return PALETTE[0];
  const d = p => ((p >> 16) - (c >> 16)) ** 2 + (((p >> 8) & 255) - ((c >> 8) & 255)) ** 2 + ((p & 255) - (c & 255)) ** 2;
  return PALETTE.reduce((a, b) => (d(b) < d(a) ? b : a));
}
// Comme payload() de slash-core : pas de barre de couleur, et une icône devant le titre (le paramètre color est gardé pour ne rien casser).
function card(color, parts, extraRows = []) {
  const c = new ContainerBuilder();
  const list = parts.filter(p => p !== null && p !== undefined && p !== false && p !== '');
  let title = null;
  if (typeof list[0] === 'string' && list[0].startsWith('## ')) {
    const [head, ...rest] = list[0].split('\n');
    title = head; if (rest.join('\n').trim()) list[0] = rest.join('\n'); else list.shift();
  }
  if (title) { c.addTextDisplayComponents(td(`## ${require('./icons')(title.slice(3))}`)); if (list.length || extraRows.length) c.addSeparatorComponents(sep()); }
  if (list[0] === '-') list.shift();
  let text = [], left = 3900 - (title ? title.length : 0);
  const flush = () => { if (text.length && left > 1) { const t = cut(text.join('\n'), left); left -= t.length; c.addTextDisplayComponents(td(t)); } text = []; };
  for (const p of [...list, ...extraRows]) {
    if (p === '-') { flush(); c.addSeparatorComponents(sep()); }
    else if (typeof p === 'string') text.push(p);
    else if (p.gallery) { flush(); c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(p.gallery))); }
    else { flush(); c.addActionRowComponents(p); }
  }
  flush();
  return c;
}

// Un texte écrit par un client part tel quel, sans icône ajoutée par le manager : brut(bloc) ou brut(() => salon.send(…)).
const brut = x => (globalThis.__glowBrut ? globalThis.__glowBrut(x) : typeof x === 'function' ? x() : x);

module.exports = { card, brut, snap, cut, td, sep, V2, ephemeral, short, paragraph, modal, radio, parseUrl, parseColor, ContainerBuilder };
