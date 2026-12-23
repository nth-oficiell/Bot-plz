// Constructeur d'embed interactif (+embed sans argument), dans l'esprit du +container de Gestion.
// Aperçu en direct, menu pour chaque partie de l'embed, choix du salon, puis envoi.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ChannelSelectMenuBuilder, ChannelType, EmbedBuilder, PermissionFlagsBits: P,
} = require('discord.js');
const { ephemeral, short, paragraph, modal, radio, parseUrl, parseColor } = require('./ui');

const T = 'Embed Builder';
const DEFAULT_COLOR = 0x6366F1;
const NO_MENTIONS = { parse: [] };
const builders = new Map(); // id du message du constructeur -> état

function remember(id, bs) {
  builders.set(id, bs);
  if (builders.size > 200) builders.delete(builders.keys().next().value);
}

const hasContent = d => !!(d.title || d.description || d.author?.name || d.footer?.text || d.thumbnail || d.image || d.fields?.length);

function toEmbed(d, preview = false) {
  const e = new EmbedBuilder();
  const safe = fn => { try { fn(); } catch { /* valeur refusée par Discord : ignorée */ } };
  if (d.title) safe(() => e.setTitle(d.title.slice(0, 256)));
  if (d.title && d.url) safe(() => e.setURL(d.url));
  if (d.description) safe(() => e.setDescription(d.description.slice(0, 4096)));
  if (d.author?.name) safe(() => e.setAuthor({ name: d.author.name.slice(0, 256), iconURL: d.author.iconURL || undefined }));
  if (d.footer?.text) safe(() => e.setFooter({ text: d.footer.text.slice(0, 2048), iconURL: d.footer.iconURL || undefined }));
  if (d.thumbnail) safe(() => e.setThumbnail(d.thumbnail));
  if (d.image) safe(() => e.setImage(d.image));
  if (d.timestamp) e.setTimestamp();
  e.setColor(d.color ?? DEFAULT_COLOR);
  for (const f of d.fields || []) safe(() => e.addFields({ name: f.name.slice(0, 256), value: f.value.slice(0, 1024), inline: !!f.inline }));
  if (preview && !hasContent(d)) e.setDescription('*Embed vide : utilise le menu ci-dessous pour le remplir.*');
  return e;
}

function fromEmbed(raw) {
  const d = { fields: [] };
  if (raw.title) d.title = raw.title;
  if (raw.url) d.url = raw.url;
  if (raw.description) d.description = raw.description;
  if (raw.author?.name) d.author = { name: raw.author.name, iconURL: raw.author.icon_url || raw.author.iconURL };
  if (raw.footer?.text) d.footer = { text: raw.footer.text, iconURL: raw.footer.icon_url || raw.footer.iconURL };
  if (raw.thumbnail?.url) d.thumbnail = raw.thumbnail.url;
  if (raw.image?.url) d.image = raw.image.url;
  if (raw.timestamp) d.timestamp = true;
  if (raw.color != null) d.color = raw.color;
  for (const f of raw.fields || []) d.fields.push({ name: f.name, value: f.value, inline: !!f.inline });
  return d;
}

function linkRow(buttons) {
  if (!buttons?.length) return null;
  return new ActionRowBuilder().addComponents(buttons.map(b => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(b.label).setURL(b.url)));
}

// Message final envoyé dans le salon.
function finalMessage(bs, author) {
  const canEveryone = !!author?.permissions?.has?.(P.MentionEveryone);
  const out = {
    content: bs.content || undefined,
    embeds: [toEmbed(bs.data)],
    components: [],
    allowedMentions: { parse: canEveryone ? ['users', 'roles', 'everyone'] : ['users', 'roles'] },
  };
  const row = linkRow(bs.buttons);
  if (row) out.components.push(row);
  return out;
}

function render(bs) {
  const opt = (label, value, description) => {
    const o = new StringSelectMenuOptionBuilder().setLabel(label).setValue(value);
    if (description) o.setDescription(description);
    return o;
  };
  const menu = new StringSelectMenuBuilder().setCustomId('emb_menu').setPlaceholder('Fais un choix').addOptions(
    opt('» Actualiser le sélecteur', 'refresh'),
    opt('Modifier le titre', 'title'),
    opt('Modifier la description', 'description'),
    opt("Modifier l'auteur", 'author'),
    opt('Modifier le footer', 'footer'),
    opt('Modifier le thumbnail', 'thumbnail'),
    opt("Modifier l'image", 'image'),
    opt('Modifier la couleur', 'color'),
    opt(`Timestamp : ${bs.data.timestamp ? 'activé' : 'désactivé'}`, 'timestamp'),
    opt('Ajouter un field', 'addfield'),
    opt('Supprimer un field', 'rmfield'),
    opt('Texte au-dessus de l\'embed', 'content', 'Pour mentionner un rôle par exemple'),
    opt('Ajouter un bouton lien', 'addbutton', `${bs.buttons.length}/5 boutons`),
    opt('Supprimer les boutons', 'clearbuttons'),
    opt('Copier un embed existant', 'copy', 'Pour le modifier ou en repartir'),
  );
  const channel = new ChannelSelectMenuBuilder().setCustomId('emb_channel')
    .setPlaceholder('Salon où envoyer l\'embed')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    .setDefaultChannels(bs.channelId);
  const buttons = [
    new ButtonBuilder().setCustomId('emb_send').setLabel('Envoyer').setStyle(ButtonStyle.Success),
  ];
  if (bs.sourceId) buttons.push(new ButtonBuilder().setCustomId('emb_update').setLabel('Remplacer le message copié').setStyle(ButtonStyle.Primary));
  buttons.push(new ButtonBuilder().setCustomId('emb_destroy').setLabel('Détruire').setStyle(ButtonStyle.Danger));

  const preview = [toEmbed(bs.data, true)];
  const extra = [];
  if (bs.content) extra.push(`**Texte au-dessus :** ${bs.content.slice(0, 300)}`);
  if (bs.buttons.length) extra.push(`**Boutons :** ${bs.buttons.map(b => `[${b.label}](${b.url})`).join(' · ')}`);
  return {
    content: extra.length ? extra.join('\n') : undefined,
    embeds: preview,
    components: [
      new ActionRowBuilder().addComponents(menu),
      new ActionRowBuilder().addComponents(channel),
      new ActionRowBuilder().addComponents(...buttons),
    ],
    allowedMentions: NO_MENTIONS,
  };
}

function builderModal(kind, bs) {
  const d = bs.data;
  switch (kind) {
    case 'title': return modal('emb_m_title', T, [
      ['Titre de l\'embed ?', short('title', false, { max: 256, placeholder: 'Titre', value: d.title })],
      ['Lien du titre ? (non obligatoire)', short('url', false, { max: 512, placeholder: 'Lien', value: d.url })],
    ]);
    case 'description': return modal('emb_m_description', T, [
      ['Description de l\'embed ?', paragraph('description', false, { max: 4000, placeholder: 'Texte (markdown accepté)', value: d.description })],
    ]);
    case 'author': return modal('emb_m_author', T, [
      ['Nom de l\'auteur ?', short('name', false, { max: 256, placeholder: 'Nom', value: d.author?.name })],
      ['Icône de l\'auteur ? (lien)', short('icon', false, { max: 512, placeholder: 'Lien', value: d.author?.iconURL })],
    ]);
    case 'footer': return modal('emb_m_footer', T, [
      ['Texte du footer ?', short('text', false, { max: 2048, placeholder: 'Texte', value: d.footer?.text })],
      ['Icône du footer ? (lien)', short('icon', false, { max: 512, placeholder: 'Lien', value: d.footer?.iconURL })],
    ]);
    case 'thumbnail': return modal('emb_m_thumbnail', T, [
      ['Thumbnail ? (lien)', short('url', false, { max: 512, placeholder: 'Lien (vide pour retirer)', value: d.thumbnail })],
    ]);
    case 'image': return modal('emb_m_image', T, [
      ['Image ? (lien)', short('url', false, { max: 512, placeholder: 'Lien (vide pour retirer)', value: d.image })],
    ]);
    case 'color': return modal('emb_m_color', T, [
      ['Couleur hexadécimale (vide pour défaut)', short('color', false, { max: 7, placeholder: '#5865F2', value: d.color != null ? `#${d.color.toString(16).padStart(6, '0')}` : undefined })],
    ]);
    case 'addfield': return modal('emb_m_addfield', T, [
      ['Nom du field', short('name', true, { max: 256, placeholder: 'Nom' })],
      ['Valeur du field', paragraph('value', true, { max: 1024, placeholder: 'Valeur' })],
      ['Affichage en ligne', radio('inline', [
        ['no', 'Non', 'Le field prend toute la largeur'],
        ['yes', 'Oui', 'Le field est affiché à côté des autres'],
      ])],
    ]);
    case 'rmfield': return modal('emb_m_rmfield', T, [
      ['Numéro du field à supprimer', short('n', true, { max: 2, placeholder: '1' })],
    ]);
    case 'content': return modal('emb_m_content', T, [
      ['Texte au-dessus de l\'embed (vide pour retirer)', paragraph('content', false, { max: 2000, placeholder: '@Annonces nouvelle info !', value: bs.content })],
    ]);
    case 'addbutton': return modal('emb_m_addbutton', T, [
      ['Texte du bouton', short('label', true, { max: 80, placeholder: 'Notre site' })],
      ['Lien du bouton', short('url', true, { max: 512, placeholder: 'https://exemple.fr' })],
    ]);
    case 'copy': return modal('emb_m_copy', T, [
      ['ID du message (même salon)', short('id', true, { max: 25, placeholder: '123456789012345678' })],
    ]);
  }
  return null;
}

function applyEdit(bs, mutate) {
  const next = structuredClone(bs.data);
  next.fields ??= [];
  const err = mutate(next);
  if (err) return err;
  if (toEmbed(next).length > 6000) return 'L\'embed dépasse la limite de 6000 caractères.';
  bs.data = next;
  return null;
}

async function open(message) {
  const bs = { userId: message.author.id, channelId: message.channel.id, data: { fields: [] }, content: '', buttons: [], sourceId: null };
  const sent = await message.channel.send(render(bs)).catch(e => { console.error('[embedbuilder]', e); return null; });
  if (sent) remember(sent.id, bs);
  return sent;
}

async function onInteraction(interaction) {
  const bs = builders.get(interaction.message?.id);
  if (!bs) return interaction.reply(ephemeral('Ce constructeur a expiré, relance la commande.'));
  if (interaction.user.id !== bs.userId) return interaction.reply(ephemeral('Ce constructeur ne t\'appartient pas.'));
  const fail = m => interaction.reply(ephemeral(m));

  if (interaction.isChannelSelectMenu()) {
    bs.channelId = interaction.values[0] || bs.channelId;
    return interaction.update(render(bs));
  }

  if (interaction.isStringSelectMenu()) {
    const v = interaction.values[0];
    if (v === 'refresh') return interaction.update(render(bs));
    if (v === 'timestamp') { bs.data.timestamp = !bs.data.timestamp; return interaction.update(render(bs)); }
    if (v === 'clearbuttons') { bs.buttons = []; return interaction.update(render(bs)); }
    if (v === 'addbutton' && bs.buttons.length >= 5) return fail('5 boutons maximum.');
    const m = builderModal(v, bs);
    return m ? interaction.showModal(m) : interaction.update(render(bs));
  }

  if (interaction.isButton()) {
    if (interaction.customId === 'emb_destroy') {
      builders.delete(interaction.message.id);
      await interaction.deferUpdate();
      return interaction.message.delete().catch(() => {});
    }
    if (!hasContent(bs.data)) return fail('L\'embed est vide : ajoute au moins un titre, une description, une image ou un field.');
    if (interaction.customId === 'emb_update') {
      const target = await interaction.channel.messages.fetch(bs.sourceId).catch(() => null);
      if (!target) return fail('Le message copié n\'existe plus.');
      if (target.author.id !== interaction.client.user.id) return fail('Je ne peux remplacer que mes propres messages.');
      const ok = await target.edit(finalMessage(bs, interaction.member)).then(() => true).catch(() => false);
      if (!ok) return fail('Impossible de modifier ce message.');
      builders.delete(interaction.message.id);
      await interaction.deferUpdate();
      await interaction.message.delete().catch(() => {});
      return interaction.followUp(ephemeral(`Message remplacé : ${target.url}`));
    }
    if (interaction.customId === 'emb_send') {
      const ch = interaction.guild.channels.cache.get(bs.channelId);
      if (!ch?.send) return fail('Salon introuvable, choisis-en un autre.');
      const me = interaction.guild.members.me;
      if (me && !ch.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages, P.EmbedLinks])) return fail(`Je ne peux pas envoyer d'embed dans <#${ch.id}>.`);
      if (!ch.permissionsFor(interaction.member)?.has([P.ViewChannel, P.SendMessages])) return fail(`Tu ne peux pas écrire dans <#${ch.id}>.`);
      const sent = await ch.send(finalMessage(bs, interaction.member)).catch(e => { console.error('[embedbuilder]', e); return null; });
      if (!sent) return fail('Impossible d\'envoyer l\'embed (lien d\'image ou de bouton refusé par Discord ?).');
      builders.delete(interaction.message.id);
      await interaction.deferUpdate();
      await interaction.message.delete().catch(() => {});
      if (ch.id !== interaction.channelId) return interaction.followUp(ephemeral(`Embed envoyé dans <#${ch.id}> : ${sent.url}`));
      return;
    }
    return;
  }

  if (interaction.isModalSubmit()) {
    const f = interaction.fields;
    const val = id => f.getTextInputValue(id).trim();
    let err = null;
    switch (interaction.customId) {
      case 'emb_m_title': {
        const url = val('url');
        if (url && !parseUrl(url)) return fail('Lien invalide.');
        err = applyEdit(bs, d => { d.title = val('title') || undefined; d.url = url ? parseUrl(url) : undefined; });
        break;
      }
      case 'emb_m_description':
        err = applyEdit(bs, d => { d.description = val('description') || undefined; });
        break;
      case 'emb_m_author': case 'emb_m_footer': {
        const isAuthor = interaction.customId === 'emb_m_author';
        const icon = val('icon');
        if (icon && !parseUrl(icon)) return fail('Lien d\'icône invalide.');
        const text = val(isAuthor ? 'name' : 'text');
        err = applyEdit(bs, d => {
          const v = text ? (isAuthor ? { name: text } : { text }) : undefined;
          if (v && icon) v.iconURL = parseUrl(icon);
          d[isAuthor ? 'author' : 'footer'] = v;
        });
        break;
      }
      case 'emb_m_thumbnail': case 'emb_m_image': {
        const url = val('url');
        if (url && !parseUrl(url)) return fail('Lien invalide.');
        const key = interaction.customId === 'emb_m_thumbnail' ? 'thumbnail' : 'image';
        err = applyEdit(bs, d => { d[key] = url ? parseUrl(url) : undefined; });
        break;
      }
      case 'emb_m_color': {
        const raw = val('color');
        const c = raw ? parseColor(raw) : null;
        if (raw && c === null) return fail('Couleur invalide, exemple : #5865F2');
        err = applyEdit(bs, d => { d.color = c ?? undefined; });
        break;
      }
      case 'emb_m_addfield':
        err = applyEdit(bs, d => {
          if (d.fields.length >= 25) return 'Limite de 25 fields atteinte.';
          d.fields.push({ name: val('name'), value: val('value'), inline: f.getRadioGroup('inline') === 'yes' });
        });
        break;
      case 'emb_m_rmfield': {
        const n = Number(val('n'));
        err = applyEdit(bs, d => {
          if (!Number.isInteger(n) || n < 1 || n > d.fields.length) return `Numéro invalide (il y a ${d.fields.length} field(s)).`;
          d.fields.splice(n - 1, 1);
        });
        break;
      }
      case 'emb_m_content':
        bs.content = val('content');
        break;
      case 'emb_m_addbutton': {
        const url = parseUrl(val('url'));
        if (!url) return fail('Lien du bouton invalide.');
        if (bs.buttons.length >= 5) return fail('5 boutons maximum.');
        bs.buttons.push({ label: val('label').slice(0, 80), url });
        break;
      }
      case 'emb_m_copy': {
        const target = await interaction.channel.messages.fetch(val('id')).catch(() => null);
        if (!target) return fail('Message introuvable dans ce salon.');
        if (!target.embeds.length) return fail('Ce message ne contient aucun embed.');
        const copy = fromEmbed(target.embeds[0].toJSON());
        err = applyEdit(bs, d => { Object.keys(d).forEach(k => delete d[k]); Object.assign(d, copy); });
        if (!err) {
          bs.content = target.content || '';
          bs.buttons = [];
          for (const row of target.components || []) {
            for (const c of row.components || []) if (c.url && c.label && bs.buttons.length < 5) bs.buttons.push({ label: c.label, url: c.url });
          }
          bs.sourceId = target.author.id === interaction.client.user.id ? target.id : null;
        }
        break;
      }
      default: return;
    }
    if (err) return fail(err);
    return interaction.update(render(bs));
  }
}

module.exports = { open, onInteraction, toEmbed, render, finalMessage, builders };
