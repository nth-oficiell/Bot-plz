const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags
} = require('discord.js');

const ACCENT = 0x99AAB5;

const td = (c) => new TextDisplayBuilder().setContent(String(c).slice(0, 3900));
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

function payload({ title, body, rows = [], ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder().setAccentColor(ACCENT);
  if (title) c.addTextDisplayComponents(td(`## ${title}`));
  if (title && (body || rows.length)) c.addSeparatorComponents(sep());
  if (body) c.addTextDisplayComponents(td(body));
  for (const r of rows) c.addActionRowComponents(r);
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td('-# © NexStudio'));
  return {
    components: [c],
    flags: MessageFlags.IsComponentsV2 | (ephemeral && !edit ? MessageFlags.Ephemeral : 0),
    allowedMentions: { parse: [] }
  };
}

module.exports = { ACCENT, payload };
