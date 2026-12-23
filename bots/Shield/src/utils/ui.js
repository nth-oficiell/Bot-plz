const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize, MessageFlags,
  ButtonBuilder, StringSelectMenuBuilder, SectionBuilder, ThumbnailBuilder, StringSelectMenuOptionBuilder,
} = require('discord.js');
const E = require('../settings/emojis');
const MODS = require('../settings/modules');

const e = (k) => (E[k] ? `${E[k]} ` : '');
const emo = (k) => E[k] || undefined;

const GESTION_ACCENT = 0x6366F1;
const FOOTER = '-# © Glow Bots';
const box = (color = GESTION_ACCENT) => new ContainerBuilder().setAccentColor(color);
const text = (c, s) => { c.addTextDisplayComponents(new TextDisplayBuilder().setContent(s)); return c; };
const sep = (c) => { c.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small)); return c; };
// Titre avec une vignette à droite (avatar ou icône), ou texte simple si aucune image n'est disponible.
const header = (c, s, image) => {
  if (!image) return text(c, s);
  c.addSectionComponents(new SectionBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(s))
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(image)));
  return c;
};
const footer = (c) => text(sep(c), FOOTER);
const payload = (c) => ({ components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
const ephemeral = (p) => ({ ...p, flags: p.flags | MessageFlags.Ephemeral });

const errorPayload = (msg) => payload(text(sep(text(box(0xed4245), `## ${e('error')}Action impossible`)), msg));
const okPayload = (msg) => payload(text(sep(text(box(0x57f287), `## ${e('ok')}C'est fait`)), msg));

function btn(customId, label, style, emojiKey, disabled = false) {
  const b = new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style).setDisabled(disabled);
  if (emo(emojiKey)) b.setEmoji(emo(emojiKey));
  return b;
}

function moduleSelect(customId, placeholder, describe) {
  const menu = new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder);
  for (const [id, d] of Object.entries(MODS)) {
    const o = new StringSelectMenuOptionBuilder().setLabel(d.label).setValue(id).setDescription((describe ? describe(id) : d.desc).slice(0, 100));
    if (emo(id)) o.setEmoji(emo(id));
    menu.addOptions(o);
  }
  return menu;
}

function parseDuration(s) {
  const m = String(s).trim().toLowerCase().match(/^(\d+)\s*(s|m|min|h|j|d)?$/);
  if (!m) return null;
  const unit = { s: 1e3, m: 6e4, min: 6e4, h: 36e5, j: 864e5, d: 864e5 }[m[2] || 'm'];
  const ms = Number(m[1]) * unit;
  if (ms < 1000 || ms > 28 * 864e5) return null;
  return ms;
}

function formatDuration(ms) {
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), mi = Math.floor((ms % 36e5) / 6e4), s = Math.floor((ms % 6e4) / 1e3);
  return [d && `${d}j`, h && `${h}h`, mi && `${mi}min`, s && `${s}s`].filter(Boolean).join(' ') || '0s';
}

// Valeur par defaut du champ de duree, toujours acceptee par parseDuration (une seule unite).
function durationInput(ms) {
  const m = Math.max(1000, Math.min(28 * 864e5, Math.round(Number(ms) || 0)));
  if (m % 864e5 === 0) return `${m / 864e5}d`;
  if (m % 36e5 === 0) return `${m / 36e5}h`;
  if (m % 6e4 === 0) return `${m / 6e4}m`;
  return `${Math.round(m / 1000)}s`;
}

const SANCTIONS = { none: 'Aucune', derank: 'Derank', kick: 'Kick', ban: 'Ban', mute: 'Mute' };
const sanctionLabel = (p) => (p.type === 'mute' ? `Mute (${formatDuration(p.duration)})` : SANCTIONS[p.type] || 'Aucune');
const thresholdLabel = (m) => (m.seconds == null ? `${m.count} répétitions` : `${m.count} en ${m.seconds}s`);

module.exports = {
  e, emo, box, text, sep, header, footer, payload, ephemeral, errorPayload, okPayload, btn, moduleSelect,
  GESTION_ACCENT,
  parseDuration, formatDuration, durationInput, sanctionLabel, thresholdLabel, SANCTIONS,
};
