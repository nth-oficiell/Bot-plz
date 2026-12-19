const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags
} = require('discord.js');

const GRAY = 0x99AAB5;
const FOOTER = '© NexStudio';

function payload({ title, body, footer = FOOTER, rows = [], ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder().setAccentColor(GRAY);
  if (title) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`));
  if (title && (body || rows.length)) {
    c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
  }
  if (body) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(String(body).slice(0, 3900)));
  for (const r of rows) c.addActionRowComponents(r);
  if (footer) {
    c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`-# ${footer}`));
  }
  const flags = MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0);
  return { components: [c], flags, allowedMentions: { parse: [] } };
}

module.exports = { GRAY, FOOTER, payload };
