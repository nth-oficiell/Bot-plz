const { ButtonStyle, MessageFlags } = require('discord.js');

// Panneaux Components V2 du Multibot : helpers et palette du fichier d'origine (sans emoji).
const accent = 0x36373e;
const gold = 0xfcb614;
const green = 0x59c231;
const red = 0xed4337;
const ACCENT = accent;

const flag_v2 = 1 << 15;
const flags_v2 = flag_v2;
const flags_ephemeral = flag_v2 | MessageFlags.Ephemeral;
const flags_plain = MessageFlags.Ephemeral;

function tb(content) {
  return { type: 10, content: String(content) };
}

function sep(divider = true, spacing = 1) {
  return { type: 14, divider, spacing };
}

// Section (texte + vignette optionnelle) pour un en-tete de panneau plus soigne.
function section(content, thumbnailUrl) {
  const s = { type: 9, components: [tb(content)] };
  if (typeof thumbnailUrl === 'string' && /^https?:\/\/\S+$/i.test(thumbnailUrl)) {
    s.accessory = { type: 11, media: { url: thumbnailUrl } };
  }
  return s;
}

function row(...components) {
  return { type: 1, components };
}

function panel(blocks, col = accent) {
  return { type: 17, accent_color: col, components: blocks };
}

function mp(content, col = accent) {
  return panel([tb(content)], col);
}

function button(customId, label, style = ButtonStyle.Secondary, disabled = false) {
  const b = { type: 2, style, custom_id: customId, label };
  if (disabled) b.disabled = true;
  return b;
}

// Bouton lien (style gris avec fleche, comme Discord) pour les panneaux d'aide.
function link(url, label) {
  return { type: 2, style: ButtonStyle.Link, url, label };
}

function sel(opts) {
  return {
    type: 3,
    custom_id: opts.customId,
    placeholder: opts.placeholder ?? 'Sélectionnez une option',
    min_values: opts.minValues ?? 1,
    max_values: opts.maxValues ?? 1,
    options: opts.options.map((o) => {
      const out = { label: o.label, value: o.value };
      if (o.description !== undefined) out.description = o.description;
      if (o.default !== undefined) out.default = o.default;
      return out;
    }),
  };
}

function bar(done, total, size = 16) {
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const filled = Math.round(ratio * size);
  return `${'█'.repeat(filled)}${'░'.repeat(size - filled)}`;
}

// Reponse simple en container (messages .dm on/off, serveur requis).
function container(title, body, col = accent) {
  const blocks = [];
  if (title) blocks.push(tb(`## ${title}`));
  if (title && body) blocks.push(sep());
  if (body) blocks.push(tb(body));
  blocks.push(sep(), tb('-# © Glow Bots'));
  return { components: [panel(blocks, col)], flags: flags_v2, allowedMentions: { parse: [] } };
}

module.exports = {
  accent, gold, green, red, ACCENT,
  flag_v2, flags_v2, flags_ephemeral, flags_plain,
  tb, sep, section, row, panel, mp, button, link, sel, bar, container,
};
