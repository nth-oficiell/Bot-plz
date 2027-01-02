const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  ModalBuilder, TextInputBuilder, TextInputStyle, LabelBuilder, RadioGroupBuilder, RadioGroupOptionBuilder,
  StringSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder, MentionableSelectMenuBuilder, ChannelSelectMenuBuilder,
} = require('discord.js');

const td = (content) => new TextDisplayBuilder().setContent(content);
const sep = (large = false, divider = true) =>
  new SeparatorBuilder().setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small).setDivider(divider);

const V2 = MessageFlags.IsComponentsV2;
const WHITE = 0xFFFFFF;
// Texte simple dans un container sans couleur, et la même chose visible seulement par la personne.
const textBox = (content) => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(content))], flags: V2, allowedMentions: { parse: [] } });
const ephemeral = (content) => ({ ...textBox(content), flags: V2 | MessageFlags.Ephemeral });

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
    // Un label accepte un seul composant interactif : chaque type a sa methode dediee.
    if (comp instanceof RadioGroupBuilder) l.setRadioGroupComponent(comp);
    else if (comp instanceof StringSelectMenuBuilder) l.setStringSelectMenuComponent(comp);
    else if (comp instanceof UserSelectMenuBuilder) l.setUserSelectMenuComponent(comp);
    else if (comp instanceof RoleSelectMenuBuilder) l.setRoleSelectMenuComponent(comp);
    else if (comp instanceof MentionableSelectMenuBuilder) l.setMentionableSelectMenuComponent(comp);
    else if (comp instanceof ChannelSelectMenuBuilder) l.setChannelSelectMenuComponent(comp);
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

// Un texte écrit par un client part tel quel, sans icône ajoutée par le manager : brut(bloc) ou brut(() => salon.send(…)).
const brut = x => (globalThis.__glowBrut ? globalThis.__glowBrut(x) : typeof x === 'function' ? x() : x);

module.exports = { td, sep, brut, V2, WHITE, textBox, ephemeral, short, paragraph, modal, radio, parseUrl, parseColor, ContainerBuilder };
