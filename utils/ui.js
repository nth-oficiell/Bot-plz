const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SeparatorSpacingSize,
  SectionBuilder, MediaGalleryBuilder, ActionRowBuilder, FileBuilder, MessageFlags
} = require('discord.js');

const text = c => new TextDisplayBuilder().setContent(c);
const sep = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
const row = (...c) => new ActionRowBuilder().addComponents(...c);
// Un message V2 ne montre un fichier joint que s'il est cité dans le container.
const file = name => new FileBuilder().setURL(`attachment://${name}`);
const ts = ms => Math.floor(ms / 1000);
// Discord refuse un message de plus de 4000 caractères : on garde les premières lignes qui tiennent.
function fit(lines, glue = '\n', max = 3600) {
  const out = [];
  let size = 0;
  for (const l of lines) {
    size += l.length + glue.length;
    if (size > max) return [...out, `… et ${lines.length - out.length} autre(s)`].join(glue);
    out.push(l);
  }
  return out.join(glue);
}

function box(parts) {
  const c = new ContainerBuilder();
  for (const p of parts.filter(Boolean)) {
    if (p instanceof TextDisplayBuilder) c.addTextDisplayComponents(p);
    else if (p instanceof SeparatorBuilder) c.addSeparatorComponents(p);
    else if (p instanceof ActionRowBuilder) c.addActionRowComponents(p);
    else if (p instanceof SectionBuilder) c.addSectionComponents(p);
    else if (p instanceof MediaGalleryBuilder) c.addMediaGalleryComponents(p);
    else if (p instanceof FileBuilder) c.addFileComponents(p);
  }
  // Pied de page commun (sauf panneau déjà proche des 40 composants autorisés).
  if (parts.filter(Boolean).length < 20) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(text(`-# ${require('../config').brand || 'Glow Bots'}`));
  }
  return c;
}

const v2 = parts => ({ components: [box(parts)], flags: MessageFlags.IsComponentsV2 });
// Toutes les reponses du manager sont publiques : v2e garde le meme rendu sans le flag Ephemeral.
const v2e = parts => v2(parts);
// Reponse ephemere V2 : utilisee uniquement par les commandes du panneau de tickets.
const v2eph = parts => ({ components: [box(parts)], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });

module.exports = { text, sep, row, file, ts, fit, box, v2, v2e, v2eph };
