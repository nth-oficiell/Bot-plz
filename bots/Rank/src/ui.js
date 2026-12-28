// Briques d'affichage : containers sans couleur, sans emoji.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, ContainerBuilder, MentionableSelectMenuBuilder, MessageFlags,
  ModalBuilder, RoleSelectMenuBuilder, SectionBuilder, SeparatorBuilder, StringSelectMenuBuilder, TextDisplayBuilder, TextInputBuilder, TextInputStyle, ThumbnailBuilder,
} = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const MAX = 3900; // Discord refuse plus de 4000 caractères de texte par message
const td = s => new TextDisplayBuilder().setContent(String(s));
const short = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const when = (ms, f = 'R') => `<t:${Math.floor(ms / 1000)}:${f}>`;
// Garde des lignes entières, et dit combien il en manque.
function lines(list, max = 3000) {
  const out = [];
  let size = 0;
  for (const l of list) { size += l.length + 1; if (size > max) return `${out.join('\n')}\n… et ${list.length - out.length} de plus`; out.push(l); }
  return out.join('\n');
}

// Un écran : titre (photo à droite si donnée), puis des blocs séparés par un trait. Un bloc est un texte, une ligne de boutons ou de menu,
// ou une liste de tout ça sans trait entre eux.
function screen({ title, sub, thumb, blocks = [], foot }) {
  const c = new ContainerBuilder();
  let left = MAX;
  const text = s => { const t = short(s, Math.max(1, left)); left -= t.length; return td(t); };
  const head = text(`## ${title}${sub ? `\n${sub}` : ''}`);
  if (thumb) c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(head).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  else c.addTextDisplayComponents(head);
  for (const b of blocks) {
    const parts = [b].flat().filter(Boolean);
    if (!parts.length) continue;
    c.addSeparatorComponents(new SeparatorBuilder());
    for (const p of parts) { if (typeof p !== 'string') c.addActionRowComponents(p); else if (left > 1) c.addTextDisplayComponents(text(p)); }
  }
  if (foot && left > 1) { c.addSeparatorComponents(new SeparatorBuilder()); c.addTextDisplayComponents(text(`-# ${foot}`)); }
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}
const note = s => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(short(s, MAX)))], flags: V2, allowedMentions: { parse: [] } });
const quiet = p => ({ ...p, flags: V2 | MessageFlags.Ephemeral });

const row = c => new ActionRowBuilder().addComponents(c);
const btn = (id, label, off = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);
const buttons = (...list) => new ActionRowBuilder().addComponents(list.filter(Boolean));
// options : [valeur, nom, description, choisi]
function select(id, placeholder, options, { min = 1, max = 1 } = {}) {
  return row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(short(placeholder, 150)).setMinValues(min).setMaxValues(Math.min(max, options.length))
    .addOptions(options.slice(0, 25).map(([value, label, description, on]) => ({ value: String(value), label: short(label, 100), ...(description ? { description: short(description, 100) } : {}), default: Boolean(on) }))));
}
const roles = (id, placeholder, ids) => row(new RoleSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setMinValues(0).setMaxValues(25).setDefaultRoles(ids.slice(0, 25)));
function people(id, placeholder, ids, guild) {
  const m = new MentionableSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setMinValues(0).setMaxValues(25);
  for (const x of ids.slice(0, 25)) if (guild.roles.cache.has(x)) m.addDefaultRoles(x); else m.addDefaultUsers(x);
  return row(m);
}
const channel = (id, placeholder, current) => row(new ChannelSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).setMinValues(0).setMaxValues(1)
  .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setDefaultChannels(current ? [current] : []));
// fields : [clé, nom, { long, max, value, optional, placeholder }]
function modal(id, title, fields) {
  return new ModalBuilder().setCustomId(id).setTitle(short(title, 45)).addComponents(fields.map(([key, label, o = {}]) => {
    const t = new TextInputBuilder().setCustomId(key).setLabel(short(label, 45)).setStyle(o.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(!o.optional).setMaxLength(o.max || 100);
    if (o.value) t.setValue(short(o.value, o.max || 100));
    if (o.placeholder) t.setPlaceholder(short(o.placeholder, 100));
    return row(t);
  }));
}

module.exports = { short, plural, when, lines, screen, note, quiet, btn, buttons, select, roles, people, channel, modal };
