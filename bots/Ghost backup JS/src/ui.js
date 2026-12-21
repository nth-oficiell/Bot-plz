const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags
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

function payload({ title, body, footer = FOOTER, rows = [], ephemeral = false, edit = false } = {}) {
  const c = new ContainerBuilder().setAccentColor(ACCENT);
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

module.exports = { FOOTER, LOADING, CHECK, TITLE, TRASH, WARN, ERROR, GEAR, ACCENT, payload };
