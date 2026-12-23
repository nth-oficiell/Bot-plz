const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  SectionBuilder, ThumbnailBuilder, FileBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');

const FOOTER = '© Glow Bots';
const LOADING = '<a:857273loading:1584335868833955941>';
const CHECK = '<:94550discordblurplecheckmark:1584335867307229287>';
const TITLE = '<:864765silverscrollicon:1584337726096941079>';
const TRASH = '<:66704trash:1584338117144486110>';
const WARN = '<a:209331warning:1584338256277934190>';
const ERROR = '<:233446highwarning:1584338550189465814>';
const GEAR = '<:108994silversettingsgearicon:1584338748013813861>';
const ACCENT = 0x6366F1;
const GREEN = 0x57F287;
const RED = 0xED4245;

const text = s => new TextDisplayBuilder().setContent(s);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const linkRow = (label, url) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url)
);
const imageOf = user => {
  try { return user?.displayAvatarURL?.({ size: 256 }) || null; } catch { return null; }
};

// Couleur selon l'icône du titre : rouge pour une erreur, vert pour un succès.
const colorOf = title => (String(title).startsWith(ERROR) ? RED : String(title).startsWith(CHECK) ? GREEN : ACCENT);

// `body` : un texte ou une liste de blocs séparés par une ligne (3900 caractères au total).
// `file` : nom d'un fichier joint au message, affiché dans la carte.
function payload({ title, desc, thumb, body, file, footer = FOOTER, rows = [], ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder().setAccentColor(colorOf(title));
  const head = `## ${title}${desc ? `\n${desc}` : ''}`;
  if (title && thumb) {
    c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(text(head)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  } else if (title) c.addTextDisplayComponents(text(head));
  let left = 3800 - (title ? head.length : 0);
  let first = !title;
  for (const block of (Array.isArray(body) ? body : [body]).filter(Boolean)) {
    const part = String(block).slice(0, Math.max(0, left));
    if (!part.trim()) continue;
    left -= part.length;
    if (!first) c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(text(part));
    first = false;
  }
  if (file) c.addFileComponents(new FileBuilder().setURL(`attachment://${file}`));
  if (rows.length && !first) c.addSeparatorComponents(sep());
  for (const r of rows) c.addActionRowComponents(r);
  if (footer) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(text(`-# ${footer}`));
  }
  const flags = MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0);
  return { components: [c], flags, allowedMentions: { parse: [] } };
}

module.exports = { FOOTER, LOADING, CHECK, TITLE, TRASH, WARN, ERROR, GEAR, ACCENT, linkRow, imageOf, payload };
