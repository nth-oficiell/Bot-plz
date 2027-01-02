// Briques d'affichage : des fiches claires, sans couleur et sans emoji écrit (le manager ajoute les icônes à l'envoi).
// Le style est expliqué dans docs/containers.md, partie 8.
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ContainerBuilder, LabelBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  MessageFlags, ModalBuilder, RoleSelectMenuBuilder, SectionBuilder, SeparatorBuilder, SeparatorSpacingSize, StringSelectMenuBuilder, TextDisplayBuilder, TextInputBuilder,
  TextInputStyle, ThumbnailBuilder, UserSelectMenuBuilder,
} = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
const td = s => new TextDisplayBuilder().setContent(cut(s, 3900) || '\u200b');
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
// Un texte écrit par quelqu'un, dans une fiche : pas de titre, de mention ni de bloc de code qui casse la mise en page.
const clean = (s, n = 1000) => cut(String(s ?? '').replace(/```/g, "'''").replace(/^(\s*)(#{1,3}|-#|>{1,3}) /gm, '$1\\$2 ').replace(/@(everyone|here)/g, '@\u200b$1').replace(/\n{3,}/g, '\n\n').trim(), n);

// side : une image (lien ou attachment://…) ou un bouton, à droite du texte.
function withSide(text, side) {
  if (!side) return null;
  const s = new SectionBuilder().addTextDisplayComponents(td(text));
  return typeof side === 'string' ? s.setThumbnailAccessory(new ThumbnailBuilder().setURL(side)) : s.setButtonAccessory(side);
}
function put(c, p) {
  if (typeof p === 'string') return c.addTextDisplayComponents(td(p));
  if (p instanceof ActionRowBuilder) return c.addActionRowComponents(p);
  if (p.text) { const s = withSide(p.text, p.side); if (s) c.addSectionComponents(s); else c.addTextDisplayComponents(td(p.text)); }
  if (p.images?.length) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(p.images.slice(0, 10).map(u => new MediaGalleryItemBuilder().setURL(u))));
  for (const r of p.rows || []) if (r) c.addActionRowComponents(r);
  return c;
}
// Une fiche : titre (avec une image ou un bouton à droite), des parties séparées par un trait, puis les menus et boutons.
//   parts : 'texte' | { text, side, images: [liens], rows: [lignes] }      files : [{ name, data }]      ping : { users: [], roles: [] }
function fiche({ title, sub, side, parts = [], rows = [], foot, files = [], ping, above } = {}) {
  const c = new ContainerBuilder(), list = parts.filter(Boolean);
  if (above) c.addTextDisplayComponents(td(above)); // une mention, au-dessus du titre
  if (title) put(c, { text: `## ${title}${sub ? `\n${sub}` : ''}`, side });
  list.forEach((p, n) => { if (title || n) c.addSeparatorComponents(sep()); put(c, p); });
  const end = rows.filter(Boolean);
  if (end.length && !list.length && title) c.addSeparatorComponents(sep());
  for (const r of end) c.addActionRowComponents(r);
  if (foot) c.addTextDisplayComponents(td(`-# ${foot}`));
  return {
    components: [c], flags: V2, allowedMentions: { parse: [], ...(ping || {}) },
    ...(files.length ? { files: files.map(f => new AttachmentBuilder(f.data, { name: f.name })), attachments: [] } : {}),
  };
}
// Une réponse courte : une phrase, et au plus une ligne de détail en petit.
const note = (text, detail) => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(`${text}${detail ? `\n-# ${detail}` : ''}`))], flags: V2, allowedMentions: { parse: [] } });
const quiet = p => ({ ...p, flags: (p.flags || V2) | MessageFlags.Ephemeral });

const btn = (id, label, off = false) => new ButtonBuilder().setCustomId(id).setLabel(cut(label, 80)).setStyle(ButtonStyle.Secondary).setDisabled(Boolean(off));
const link = (url, label) => new ButtonBuilder().setURL(url).setLabel(cut(label, 80)).setStyle(ButtonStyle.Link);
const buttons = (...list) => { const l = list.flat().filter(Boolean).slice(0, 5); return l.length ? new ActionRowBuilder().addComponents(l) : null; };
const row = x => new ActionRowBuilder().addComponents(x);
// options : [valeur, nom, description]. max > 1 : plusieurs choix.
function menu(id, placeholder, options, current, { min = 1, max = 1 } = {}) {
  const on = new Set([].concat(current ?? []).map(String)), l = options.slice(0, 25);
  return row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(cut(placeholder, 150)).setMinValues(Math.min(min, l.length)).setMaxValues(Math.min(Math.max(max, 1), l.length))
    .addOptions(l.map(([value, label, description]) => ({ label: cut(label, 100), value: String(value), ...(description ? { description: cut(description, 100) } : {}), default: on.has(String(value)) }))));
}
const pick = (B, set) => (id, placeholder, current, { max = 1, types } = {}) => {
  const m = new B().setCustomId(id).setPlaceholder(cut(placeholder, 150)).setMinValues(0).setMaxValues(max), ids = [].concat(current ?? []).filter(Boolean).slice(0, max);
  if (types) m.setChannelTypes(types);
  if (ids.length) m[set](ids);
  return row(m);
};
const roles = pick(RoleSelectMenuBuilder, 'setDefaultRoles');
const channels = pick(ChannelSelectMenuBuilder, 'setDefaultChannels');
const users = pick(UserSelectMenuBuilder, 'setDefaultUsers');
// fields : [{ id, label, hint, value, long, need, max, placeholder }]
function form(id, title, fields) {
  return new ModalBuilder().setCustomId(id).setTitle(cut(title, 45)).addLabelComponents(fields.slice(0, 5).map(f => {
    const t = new TextInputBuilder().setCustomId(f.id).setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(Boolean(f.need)).setMaxLength(f.max || 300);
    if (f.value) t.setValue(cut(f.value, f.max || 300));
    if (f.placeholder) t.setPlaceholder(cut(f.placeholder, 100));
    const l = new LabelBuilder().setLabel(cut(f.label, 45)).setTextInputComponent(t);
    if (f.hint) l.setDescription(cut(f.hint, 100));
    return l;
  }));
}

const nf = n => Number(Math.round(n || 0)).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const plural = (n, one, many = `${one}s`) => `${nf(n)} ${Math.abs(Math.round(n)) > 1 ? many : one}`;
const stamp = (ms, f = 'f') => `<t:${Math.floor(ms / 1000)}:${f}>`;
// 90 -> « 1 min 30 s », 3720 -> « 1 h 2 min »
function span(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (d ? [`${d} j`, h && `${h} h`] : h ? [`${h} h`, m && `${m} min`] : m ? [`${m} min`, s && `${s} s`] : [`${s} s`]).filter(Boolean).join(' ');
}

module.exports = { V2, cut, clean, td, sep, fiche, note, quiet, btn, link, buttons, row, menu, roles, channels, users, form, nf, plural, stamp, span };
