const {
  ChannelType, PermissionFlagsBits: P, ContainerBuilder, SectionBuilder, ThumbnailBuilder,
  MediaGalleryBuilder, MediaGalleryItemBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const { COLORS, payload, resolveChannel, parseHex, validUrl } = require('../core');
const { td, sep, V2, textBox, brut } = require('../ui');

const REACTIONS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣'];
const can = (ctx, perm) => ctx.can([perm], { mod: true });
const deny = ctx => ctx.fail("Tu n'as pas la permission d'utiliser cette commande.");

// Texte de la commande tel qu'il a été tapé (garde les retours à la ligne et les apostrophes).
function afterCommand(ctx) {
  const raw = typeof ctx.raw === 'string' ? ctx.raw : ctx.args.join(' ');
  return raw.replace(/^\S+[ \t]*/, '').trim();
}

const COLOR_NAMES = {
  rouge: 0xED4245, red: 0xED4245, vert: 0x57F287, green: 0x57F287, bleu: 0x5865F2, blue: 0x5865F2,
  jaune: 0xFEE75C, yellow: 0xFEE75C, orange: 0xF0883E, violet: 0x9B59B6, purple: 0x9B59B6,
  rose: 0xEB459E, pink: 0xEB459E, noir: 0x23272A, black: 0x23272A, blanc: 0xFFFFFF, white: 0xFFFFFF,
  gris: 0x99AAB5, gray: 0x99AAB5, grey: 0x99AAB5, cyan: 0x1ABC9C, or: 0xF1C40F, gold: 0xF1C40F,
};
const KEYS = {
  couleur: 'color', color: 'color', image: 'image', img: 'image', mini: 'thumb', vignette: 'thumb', thumbnail: 'thumb',
  pied: 'footer', footer: 'footer', bouton: 'button', button: 'button', salon: 'channel', channel: 'channel',
  mention: 'mention', ping: 'mention',
};
const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

function parseColor(v) {
  const k = String(v || '').trim().toLowerCase();
  if (COLOR_NAMES[k] !== undefined) return COLOR_NAMES[k];
  return parseHex(k);
}

function parseEmbed(ctx, text) {
  const parts = text.split('|').map(x => x.trim());
  const opts = {
    title: parts[0] === '-' ? '' : parts[0], description: parts[1] || '', color: COLORS.blue,
    image: null, thumb: null, footer: undefined, buttons: [], mentions: [], channel: ctx.channel,
  };
  for (const extra of parts.slice(2).filter(Boolean)) {
    const m = extra.match(/^([a-zA-Zé]+)\s*:\s*([\s\S]*)$/);
    const key = m && KEYS[m[1].toLowerCase()];
    const value = key ? m[2].trim() : extra;
    if (key === 'color' || (!key && parseColor(extra) !== null)) {
      const c = parseColor(value);
      if (c === null) throw new Error(`Couleur inconnue : \`${value}\`. Mets un code comme \`#5865F2\` ou un nom (rouge, vert, bleu, jaune, orange, violet, rose, noir, blanc, gris).`);
      opts.color = c;
    } else if (key === 'thumb') {
      opts.thumb = validUrl(value) || (() => { throw new Error('Lien de vignette invalide.'); })();
    } else if (key === 'image' || (!key && /^https?:\/\//i.test(extra))) {
      opts.image = validUrl(value) || (() => { throw new Error("Lien d'image invalide."); })();
    } else if (key === 'footer') {
      opts.footer = ['off', 'aucun', 'non', 'none'].includes(value.toLowerCase()) ? null : value.slice(0, 200);
    } else if (key === 'button') {
      const b = value.match(/^(.+?)\s*=\s*(https?:\/\/\S+)$/i);
      if (!b || !validUrl(b[2])) throw new Error('Bouton invalide. Exemple : `bouton:Notre site=https://exemple.fr`.');
      if (opts.buttons.length >= 5) throw new Error('5 boutons maximum.');
      opts.buttons.push({ label: b[1].slice(0, 80), url: validUrl(b[2]) });
    } else if (key === 'mention') {
      if (/^@?everyone$|^@?here$/i.test(value)) throw new Error('Les mentions everyone et here ne sont pas permises dans un embed.');
      const id = (value.match(/\d{17,20}/) || [])[0];
      if (!id || !ctx.guild.roles.cache.has(id)) throw new Error('Mention invalide : mets un rôle, par exemple `mention:@Annonces`.');
      opts.mentions.push(id);
    } else {
      const ch = resolveChannel(ctx.guild, value, TEXT_CHANNELS);
      if (!ch) throw new Error(`Option non reconnue : \`${extra.slice(0, 60)}\`. Tape \`${ctx.prefix}embed\` pour voir l'aide.`);
      opts.channel = ch;
    }
  }
  // Ancienne écriture : salon à la fin du texte, sans « | ».
  const last = opts.description.split(/\s+/).pop();
  const lastCh = parts.length === 2 && /^<#\d+>$/.test(last || '') ? resolveChannel(ctx.guild, last, TEXT_CHANNELS) : null;
  if (lastCh) { opts.channel = lastCh; opts.description = opts.description.slice(0, -last.length).trim(); }
  if (!ctx.message?.attachments?.size) { /* rien */ } else if (!opts.image) {
    const att = [...ctx.message.attachments.values()].find(a => /^image\//.test(a.contentType || '') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || ''));
    if (att) opts.image = att.url;
  }
  if (!opts.title && !opts.description && !opts.image) throw new Error(`Il faut au moins un titre, un texte ou une image. Tape \`${ctx.prefix}embed\` pour voir l'aide.`);
  if (opts.title.length > 256) opts.title = opts.title.slice(0, 256);
  if (opts.description.length > 3500) throw new Error('Le texte est trop long (3500 caractères maximum).');
  const me = ctx.guild.members.me;
  if (me && opts.channel.permissionsFor && !opts.channel.permissionsFor(me)?.has?.([P.SendMessages, P.ViewChannel])) throw new Error(`Je ne peux pas écrire dans <#${opts.channel.id}>.`);
  return opts;
}

function buildEmbed(o, author) {
  const c = new ContainerBuilder();
  if (o.color !== null) c.setAccentColor(o.color); // couleur choisie dans la commande
  const head = o.title ? `## ${o.title}` : null;
  if (o.thumb) {
    const sec = new SectionBuilder().setThumbnailAccessory(new ThumbnailBuilder().setURL(o.thumb));
    sec.addTextDisplayComponents(td(head || o.description || '\u200b'));
    if (head && o.description) sec.addTextDisplayComponents(td(o.description));
    c.addSectionComponents(sec);
  } else {
    if (head) c.addTextDisplayComponents(td(head));
    if (head && o.description) c.addSeparatorComponents(sep());
    if (o.description) c.addTextDisplayComponents(td(o.description));
  }
  if (o.image) c.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(o.image)));
  if (o.buttons.length) {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(o.buttons.map(b => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(b.label).setURL(b.url))));
  }
  if (o.mentions.length) c.addTextDisplayComponents(td(o.mentions.map(id => `<@&${id}>`).join(' ')));
  const foot = o.footer === undefined ? `Par ${author.tag}` : o.footer;
  if (foot) {
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(`-# ${foot}`));
  }
  return { components: [c], flags: V2, allowedMentions: { parse: [], roles: o.mentions } };
}

function embedHelp(p) {
  return [
    `\`${p}embed\` tout seul ouvre le **constructeur** : aperçu en direct, menu pour chaque partie, choix du salon.`,
    '',
    `**Écriture rapide :** \`${p}embed Titre | Texte\` puis des options séparées par \`|\`, dans n'importe quel ordre.`,
    '',
    '**Options :**',
    '`rouge`, `bleu`, `#5865F2`… : couleur de la barre',
    '`https://…` ou une image jointe : grande image',
    '`mini:https://…` : petite image à droite du titre',
    '`pied:texte` : texte en bas (`pied:off` pour l\'enlever)',
    '`bouton:Nom=https://…` : bouton lien (5 maximum)',
    '`mention:@rôle` : mentionne un rôle',
    '`#salon` : envoie l\'embed dans un autre salon',
    '',
    'Les retours à la ligne et le markdown (**gras**, *italique*, `> citation`, listes) sont gardés. Mets `-` comme titre pour un embed sans titre.',
    '',
    '**Exemple :**',
    `\`${p}embed Bienvenue ! | Lis bien le règlement avant d'écrire. | vert | mini:https://exemple.fr/logo.png | bouton:Règlement=https://exemple.fr | #annonces\``,
  ].join('\n');
}

module.exports = [
  {
    name: 'say', description: 'Envoyer un message du bot dans un salon', category: 'messages', perms: [P.ManageMessages], mod: true, usage: '[#salon] <message>',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      let ch = ctx.channel;
      let message = afterCommand(ctx);
      const first = message.split(/\s+/)[0];
      if (first) {
        const maybe = resolveChannel(ctx.guild, first, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
        if (maybe) { ch = maybe; message = message.slice(first.length).trim(); }
      }
      if (!message) return ctx.fail(`Utilisation : \`${ctx.prefix}say [#salon] <message>\``);
      try {
        await brut(() => ch.send(textBox(message.slice(0, 2000))));
      } catch (e) { return ctx.fail(`Impossible d'envoyer le message : ${e.message}`); }
      if (ch.id !== ctx.channel.id) return ctx.ok('Message envoyé', `Le message a été envoyé dans <#${ch.id}>.`);
    }
  },
  {
    name: 'embed', description: 'Ouvrir le constructeur d\'embed (ou écriture rapide : titre | texte | options)', category: 'messages', perms: [P.ManageMessages], mod: true, usage: '[titre | texte | options] (vide = constructeur, « aide » = options)',
    execute: async ctx => {
      if (!can(ctx, P.ManageMessages)) return deny(ctx);
      const text = afterCommand(ctx);
      // Sans texte : constructeur interactif. « +embed aide » : écriture rapide en une ligne.
      if (!text) return require('../embedbuilder').open(ctx.message);
      if (/^(aide|help)$/i.test(text)) return ctx.send({ title: 'Commande embed', body: embedHelp(ctx.prefix), color: COLORS.blue });
      let opts;
      try { opts = parseEmbed(ctx, text); } catch (e) { return ctx.fail(e.message); }
      let sent;
      try {
        sent = await opts.channel.send(buildEmbed(opts, ctx.author));
      } catch (e) { return ctx.fail(`Impossible d'envoyer l'embed : ${e.message}`); }
      if (opts.channel.id !== ctx.channel.id) return ctx.ok('Embed envoyé', `L'embed a été envoyé dans <#${opts.channel.id}>. [Voir le message](${sent.url})`);
      await ctx.message.delete().catch(() => {});
    }
  },
  {
    name: 'poll', description: 'Créer un sondage avec réactions', category: 'messages', usage: '<question> | <choix1> | <choix2> ...',
    execute: async ctx => {
      const parts = ctx.args.join(' ').split('|').map(s => s.trim()).filter(Boolean);
      if (parts.length < 3) return ctx.fail(`Utilisation : \`${ctx.prefix}poll Question ? | Choix 1 | Choix 2\` (2 à 5 choix)`);
      const question = parts[0].slice(0, 200);
      const choices = parts.slice(1, 6);
      if (choices.length < 2) return ctx.fail('Il faut entre 2 et 5 choix.');
      const msg = await ctx.channel.send(payload({
        title: 'Sondage',
        body: `**${question}**\n\n${choices.map((c, n) => `${n + 1}. ${c}`).join('\n')}`,
        color: COLORS.blue,
        footer: `Sondage de ${ctx.author.tag}`
      })).catch(e => { console.error('[poll]', e); return null; });
      if (!msg) return ctx.fail("Impossible d'envoyer le sondage.");
      for (let n = 0; n < choices.length; n++) await msg.react(REACTIONS[n]).catch(() => {});
    }
  },
];
