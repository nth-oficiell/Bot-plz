const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');

const GRAY = 0x99AAB5;
const FOOTER = 'NexStudio';

const text = content => new TextDisplayBuilder().setContent(content);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const row = (...components) => new ActionRowBuilder().addComponents(...components);
const linkButton = (label, url) => new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url);

// Toutes les reponses du bot sont publiques (pas d'ephemere) et dans un container Components V2, sans emoji.
function container({ title, body, rows = [], footer = FOOTER } = {}) {
  const c = new ContainerBuilder().setAccentColor(GRAY);
  if (title) c.addTextDisplayComponents(text(`## ${title}`));
  if (title && (body || rows.length)) c.addSeparatorComponents(sep());
  if (body) c.addTextDisplayComponents(text(String(body).slice(0, 3900)));
  for (const r of rows) c.addActionRowComponents(r);
  if (footer) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(text(`-# ${footer}`));
  }
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = { GRAY, FOOTER, text, sep, row, linkButton, container };
