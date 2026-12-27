// Briques d'affichage : containers sans couleur, sans emoji.
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  MessageFlags, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder, TextDisplayBuilder, ThumbnailBuilder,
} = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const td = s => new TextDisplayBuilder().setContent(String(s).slice(0, 4000));
const sep = (big = false) => new SeparatorBuilder().setDivider(true).setSpacing(big ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);

const nf = n => Number(Math.round(n || 0)).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
// Durée lisible : 45 min, 3,5 h, 120 h.
function dur(sec) {
  sec = sec || 0;
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  const h = sec / 3600;
  return `${h.toLocaleString('fr-FR', { maximumFractionDigits: h >= 100 ? 0 : 1 })} h`;
}
const plural = (n, one, many = `${one}s`) => `${nf(n)} ${Math.round(n) > 1 ? many : one}`;
const pct = (now, before) => {
  if (!before) return now ? 'nouveau' : 'stable';
  const p = Math.round(((now - before) / before) * 100);
  return p === 0 ? 'stable' : `${p > 0 ? '+' : ''}${p} %`;
};
const move = (now, before) => (!before ? (now ? 'nouveau' : '') : before === now ? '=' : before > now ? `+${before - now}` : `-${now - before}`);
const date = ts => new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });
const dayLabel = k => new Date(`${k}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short' });
const time = ts => new Date(ts).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à ');
const PERIODS = { 1: 'Aujourd’hui', 7: '7 derniers jours', 14: '14 derniers jours', 30: '30 derniers jours', 90: '90 derniers jours', all: 'Depuis le début' };
const periodLabel = p => PERIODS[p] || PERIODS[14];
const days = p => (p === 'all' ? 'all' : Number(p) || 14);

// Un écran : titre (avec photo à droite si donnée), puis des blocs séparés, puis les lignes de boutons.
function screen({ title, sub, thumb, blocks = [], rows = [], foot, image }) {
  const c = new ContainerBuilder();
  const head = td(`## ${title}${sub ? `\n${sub}` : ''}`);
  if (thumb) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  else c.addTextDisplayComponents(head);
  const files = [];
  if (image) {
    files.push(new AttachmentBuilder(image, { name: 'stats.png' }));
    c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://stats.png')));
  }
  for (const b of blocks.filter(Boolean)) {
    c.addSeparatorComponents(sep());
    if (b.section) c.addSectionComponents(b.section);
    else c.addTextDisplayComponents(td(b));
  }
  if (foot) { c.addSeparatorComponents(sep()); c.addTextDisplayComponents(td(`-# ${foot}`)); }
  if (rows.length) c.addSeparatorComponents(sep());
  for (const r of rows.filter(Boolean)) c.addActionRowComponents(r);
  return { components: [c], files, attachments: [], flags: V2, allowedMentions: { parse: [] } };
}
// Une image seule avec ses commandes dessous (comme les classements en image).
function picture(image, rows = []) {
  const c = new ContainerBuilder()
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://stats.png')));
  for (const r of rows.filter(Boolean)) c.addActionRowComponents(r);
  return { components: [c], files: [new AttachmentBuilder(image, { name: 'stats.png' })], attachments: [], flags: V2, allowedMentions: { parse: [] } };
}
const btn = (id, label, { on = false, off = false } = {}) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(on || off);
const buttons = list => new ActionRowBuilder().addComponents(list.slice(0, 5));
function select(id, placeholder, options, current) {
  return new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder)
    .addOptions(options.slice(0, 25).map(([value, label, description]) => ({ label: String(label).slice(0, 100), value: String(value), description: description?.slice(0, 100), default: String(value) === String(current) }))));
}
const periodSelect = (id, current, list = ['1', '7', '14', '30', '90', 'all']) => select(id, 'Période', list.map(p => [p, PERIODS[p]]), current);
const note = text => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(text))], flags: V2 | MessageFlags.Ephemeral });
// Liste numérotée : « 1. nom  valeur ».
const list = (items, empty = 'Aucune donnée sur la période.') => (items.length ? items.map((s, k) => `**${k + 1}.** ${s}`).join('\n') : empty);

module.exports = { V2, td, sep, nf, dur, plural, pct, move, date, dayLabel, time, PERIODS, periodLabel, days, screen, picture, btn, buttons, select, periodSelect, note, list, SectionBuilder, ThumbnailBuilder, ButtonBuilder, ButtonStyle };
