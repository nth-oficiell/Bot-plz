const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  SectionBuilder, ThumbnailBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle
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

// Une longue liste, dix par page. `id(page)` : le customId du bouton qui mène à cette page.
function pages(lines, page, id) {
  const n = Math.max(1, Math.ceil(lines.length / 10)), p = Math.min(Math.max(0, Number(page) || 0), n - 1);
  const btn = (label, to, off) => new ButtonBuilder().setCustomId(id(to)).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);
  return {
    text: lines.slice(p * 10, p * 10 + 10).join('\n') + (n > 1 ? `\n-# Page ${p + 1} sur ${n}` : ''),
    rows: n > 1 ? [new ActionRowBuilder().addComponents(btn('Précédent', p - 1, p === 0), btn('Suivant', p + 1, p === n - 1))] : []
  };
}

module.exports = { ACCENT, GREEN, RED, imageOf, payload, pages };
