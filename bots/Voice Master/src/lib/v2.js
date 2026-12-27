const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SectionBuilder,
  ThumbnailBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');

const COLOR = 0x6366F1;
const GREEN = 0x57F287;
const RED = 0xED4245;
const MAX_TEXT = 3800;
const FOOTER = '© Glow Bots';

const text = (content) => new TextDisplayBuilder().setContent(String(content).slice(0, MAX_TEXT));
const separator = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const linkRow = (label, url) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setLabel(label).setStyle(ButtonStyle.Link).setURL(url)
);

// Avatar d'un utilisateur ou icône d'un serveur (null si indisponible).
function imageOf(target) {
  try {
    if (typeof target?.displayAvatarURL === 'function') return target.displayAvatarURL({ size: 256 });
    if (typeof target?.iconURL === 'function') return target.iconURL({ size: 256 });
  } catch {}
  return null;
}

// Garde des lignes entières sans dépasser `max` caractères.
function fit(lines, max = 3300) {
  const out = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length + 1 > max) {
      out.push(`-# … et ${lines.length - out.length} autre(s)`);
      break;
    }
    out.push(line);
    size += line.length + 1;
  }
  return out.join('\n');
}

// Carte complète, dans le style du bot Gestion : titre, vignette, blocs séparés, boutons, pied de page.
// `body` : un texte ou une liste de blocs (un séparateur entre chaque bloc, les blocs vides sont ignorés).
function build({ title, desc, thumb, body, image, rows = [], footer = FOOTER, color = COLOR } = {}) {
  const c = new ContainerBuilder(); // couleur retirée : conteneur sans accent (le paramètre `color` n'est plus appliqué)
  const blocks = (Array.isArray(body) ? body : [body]).filter(Boolean).map(String);
  // Discord refuse plus de 4000 caractères par message : le budget est partagé entre les blocs.
  let left = MAX_TEXT;
  const take = (s) => {
    const part = String(s).slice(0, left);
    left -= part.length;
    return part;
  };
  const tail = footer ? take(`-# ${footer}`) : null;
  const head = title ? take(`## ${title}${desc ? `\n${desc}` : ''}`) : null;

  if (head && thumb) {
    c.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(text(head))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  } else if (head) c.addTextDisplayComponents(text(head));

  let first = !head;
  for (const block of blocks) {
    const part = take(block);
    if (!part.trim()) continue;
    if (!first) c.addSeparatorComponents(separator());
    c.addTextDisplayComponents(text(part));
    first = false;
  }
  if (image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(image)));
  if (rows.length) {
    if (!first) c.addSeparatorComponents(separator());
    for (const r of rows) c.addActionRowComponents(r);
  }
  if (tail) c.addSeparatorComponents(separator()).addTextDisplayComponents(text(tail));
  return c;
}

function payload(c, { ephemeral = false } = {}) {
  return {
    components: [c],
    flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
    allowedMentions: { parse: [] },
  };
}

const card = (options, opts) => payload(build(options), opts);
const panel = (title, body, opts) => card({ title, body }, opts);
const note = (body, opts) => card({ body, footer: null }, opts);
const success = (title, body, opts) => card({ title, body, color: GREEN }, opts);
const error = (body, opts) => card({ title: 'Action impossible', body, footer: null, color: RED }, opts);

// Liste de commandes, présentée comme l'aide du bot Gestion.
const commandLines = (commands, prefix) => commands.map((c) =>
  `· **\`${prefix}${c.name}${c.arguments ? ` ${c.arguments}` : ''}\`**\n-# └ **${c.description || ''}**`);

// `lines` : texte, liste de lignes ou carte ({ title, body, ... }).
const isCard = (v) => v && typeof v === 'object' && !Array.isArray(v);
const toCard = (v) => (isCard(v) ? card(v) : note(Array.isArray(v) ? v.join('\n') : v));

const msg = (lines, { ephemeral = false } = {}) => {
  const p = toCard(lines);
  return ephemeral ? { ...p, flags: p.flags | MessageFlags.Ephemeral } : p;
};
const edit = (lines) => toCard(lines);
const done = (title, body) => ({ title, body, color: GREEN });
const fail = (body) => ({ title: 'Action impossible', body, color: RED, footer: null });
// Action sur plusieurs membres : si aucun n'a pu être touché, on dit pourquoi au lieu d'annoncer une réussite.
const result = (n, title, body, none) => (n ? done(title, body) : fail(none));

module.exports = {
  COLOR, GREEN, RED, FOOTER, text, separator, linkRow,
  imageOf, fit, build, payload, card, panel,
  commandLines, msg, edit, done, fail, result,
};
