const { ButtonStyle, MessageFlags } = require('discord.js');

// Helpers Components V2 du Multibot : repris du fichier d'origine (remaders-multibot-js), sans emoji.
const accent = 0x36373e;
const green = 0x59c231;
const gold = 0xfcb614;
const red = 0xed4337;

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

module.exports = {
  accent, green, gold, red,
  flag_v2, flags_v2, flags_ephemeral, flags_plain,
  tb, sep, row, panel, mp, button, link, sel, bar,
};
