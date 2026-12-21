const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MessageFlags,
} = require('discord.js');

const td = (content) => new TextDisplayBuilder().setContent(String(content).slice(0, 3900));
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const V2 = MessageFlags.IsComponentsV2;
const ACCENT = 0x6366F1;

// Reponse simple en container (meme style gris que Gestion).
function container(title, body) {
  const c = new ContainerBuilder().setAccentColor(ACCENT);
  if (title) c.addTextDisplayComponents(td(`## ${title}`));
  if (title && body) c.addSeparatorComponents(sep());
  if (body) c.addTextDisplayComponents(td(body));
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td('-# © Glow Bots'));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

module.exports = { ACCENT, td, sep, V2, container, ContainerBuilder };
