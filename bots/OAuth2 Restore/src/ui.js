const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
  SectionBuilder, ThumbnailBuilder
} = require('discord.js');

const GREEN = 0x57F287;
const RED = 0xED4245;
const FOOTER = '© Glow Bots';

const text = content => new TextDisplayBuilder().setContent(content);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const row = (...components) => new ActionRowBuilder().addComponents(...components);
const linkButton = (label, url) => new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url);

// Avatar du bot ou du membre, affiché à droite du titre (null si indisponible).
const imageOf = user => {
  try { return user?.displayAvatarURL?.({ size: 256 }) || null; } catch { return null; }
};

// `body` : un texte ou une liste de blocs séparés par une ligne (3900 caractères au total).
// Toutes les reponses du bot sont publiques (pas d'ephemere) et dans un container Components V2, sans emoji ni couleur.
// `color` est encore passé par les commandes, mais n'est plus affiché : le titre dit déjà le résultat.
function container({ title, desc, thumb, body, rows = [], footer = FOOTER } = {}) {
  const c = new ContainerBuilder();
  const head = `## ${title}${desc ? `\n${desc}` : ''}`;
  if (title && thumb) {
    c.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(text(head))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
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
  if (rows.length && !first) c.addSeparatorComponents(sep());
  for (const r of rows) c.addActionRowComponents(r);
  if (footer) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(text(`-# ${footer}`));
  }
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = { GREEN, RED, FOOTER, imageOf, text, sep, row, linkButton, container };
