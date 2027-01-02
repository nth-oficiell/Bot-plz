const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  SectionBuilder, ThumbnailBuilder, FileBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');

const FOOTER = '© Glow Bots';
const text = s => new TextDisplayBuilder().setContent(s);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const linkRow = (label, url) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url)
);
const imageOf = user => {
  try { return user?.displayAvatarURL?.({ size: 256 }) || null; } catch { return null; }
};

// Containers sans couleur : le titre et son icône disent déjà si c'est une erreur ou un succès.
// `body` : un texte ou une liste de blocs séparés par une ligne (3900 caractères au total).
// `file` : nom d'un fichier joint au message, affiché dans la carte.
function payload({ title, desc, thumb, body, file, footer = FOOTER, rows = [], ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder();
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

module.exports = { FOOTER, linkRow, imageOf, payload };
