const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  SectionBuilder, ThumbnailBuilder
} = require('discord.js');

const ACCENT = 0x6366F1;
const GREEN = 0x57F287;
const RED = 0xED4245;

const td = (c) => new TextDisplayBuilder().setContent(String(c).slice(0, 3900));
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

const imageOf = user => {
  try { return user?.displayAvatarURL?.({ size: 256 }) || null; } catch { return null; }
};

// `body` : un texte ou une liste de blocs séparés par une ligne (3900 caractères au total).
function payload({ title, desc, thumb, body, rows = [], color = ACCENT, ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder(); // couleur retirée : conteneur sans accent (le paramètre `color` n'est plus appliqué)
  const head = `## ${title}${desc ? `\n${desc}` : ''}`;
  if (title && thumb) {
    c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(head)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  } else if (title) c.addTextDisplayComponents(td(head));
  let left = 3900 - (title ? head.length : 0);
  let first = !title;
  for (const block of (Array.isArray(body) ? body : [body]).filter(Boolean)) {
    const part = String(block).slice(0, Math.max(0, left));
    if (!part.trim()) continue;
    left -= part.length;
    if (!first) c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(part));
    first = false;
  }
  if (rows.length && !first) c.addSeparatorComponents(sep());
  for (const r of rows) c.addActionRowComponents(r);
  return {
    components: [c],
    flags: MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0),
    allowedMentions: { parse: [] }
  };
}

module.exports = { ACCENT, GREEN, RED, imageOf, payload };
