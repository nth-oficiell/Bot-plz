const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ChannelSelectMenuBuilder, ChannelType, EmbedBuilder,
} = require('discord.js');
const store = require('./store');
const botconfig = require('./botconfig');
const guildvars = require('./guildvars');
const variables = require('./variables');
const { clean, span } = require('./kit');
const { td, sep, V2, ephemeral, short, paragraph, modal, radio, parseUrl, parseColor, ContainerBuilder } = require('./ui');

const KEY = 'join';
const MSG = () => ({ type: null, content: '', embed: null, del: 0 });
const DEFAULTS = { enabled: false, dmEnabled: false, channelId: null, msg: MSG(), dm: MSG() };
const prefix = () => botconfig.get().prefix || '+';
const NO_MENTIONS = { parse: [] };

const sessions = new Map();
const builders = new Map();
function remember(map, id, value) {
  map.set(id, value);
  if (map.size > 200) map.delete(map.keys().next().value);
}

function replaceVars(str, member, channel) {
  if (!str) return '';
  const g = member.guild;
  const u = member.user;
  const ch = channel || g.channels?.cache.get(store.peek(g.id, KEY)?.channelId);
  const stamp = (ms, style) => (ms ? `<t:${Math.floor(ms / 1000)}:${style}>` : '');
  const map = {
    'user.mention': `<@${u.id}>`,
    'user.name': u.username,
    'user.displayname': member.displayName,
    'user.id': u.id,
    'user.avatar': u.displayAvatarURL({ size: 512 }),
    'user.pic': u.displayAvatarURL({ size: 512 }),
    'user.banner': u.bannerURL?.({ size: 1024 }) || '',
    'user.createdat': stamp(u.createdTimestamp, 'D'),
    'user.createddate': stamp(u.createdTimestamp, 'f'),
    'user.joinat': stamp(member.joinedTimestamp, 'D'),
    'guild.icon': g.iconURL({ size: 512 }) || '',
    'guild.createdat': stamp(g.createdTimestamp, 'D'),
    'guild.createddate': stamp(g.createdTimestamp, 'f'),
  };
  if (ch) Object.assign(map, { 'channel.mention': `<#${ch.id}>`, 'channel.name': ch.name, 'channel.id': ch.id });
  return str.replace(/\(([a-z]+\.[a-z0-9]+(?:-\d{17,20})?)\)/gi, (m, k) => {
    const v = map[k.toLowerCase()];
    if (v !== undefined) return v;
    // Une variable inconnue ne doit jamais bloquer l'envoi du message
    try { return guildvars.format(m, g); } catch { return m; }
  });
}

const renderVariables = () => variables.render();

const hasContent = (d) => !!(d.title || d.description || d.author?.name || d.footer?.text || d.thumbnail || d.image || d.fields?.length);

function toEmbed(d, member, preview = false) {
  const r = (s) => replaceVars(s, member);
  const e = new EmbedBuilder();
  const safe = (fn) => { try { fn(); } catch {  } };
  if (d.title) safe(() => e.setTitle(r(d.title).slice(0, 256)));
  if (d.title && d.url) safe(() => e.setURL(r(d.url)));
  if (d.description) safe(() => e.setDescription(r(d.description).slice(0, 4096)));
  if (d.author?.name) safe(() => e.setAuthor({ name: r(d.author.name).slice(0, 256), iconURL: d.author.iconURL ? r(d.author.iconURL) : undefined }));
  if (d.footer?.text) safe(() => e.setFooter({ text: r(d.footer.text).slice(0, 2048), iconURL: d.footer.iconURL ? r(d.footer.iconURL) : undefined }));
  if (d.thumbnail) safe(() => e.setThumbnail(r(d.thumbnail)));
  if (d.image) safe(() => e.setImage(r(d.image)));
  if (d.timestamp) e.setTimestamp();
  if (d.color != null) e.setColor(d.color);
  for (const f of d.fields || []) safe(() => e.addFields({ name: r(f.name).slice(0, 256), value: r(f.value).slice(0, 1024), inline: !!f.inline }));
  if (preview && !hasContent(d)) e.setDescription('*Embed vide, utilise le menu ci-dessous pour le modifier.*');
  return e;
}

function fromEmbed(raw) {
  const d = { fields: [] };
  if (raw.title) d.title = raw.title;
  if (raw.url) d.url = raw.url;
  if (raw.description) d.description = raw.description;
  if (raw.author?.name) d.author = { name: raw.author.name, iconURL: raw.author.iconURL || raw.author.icon_url };
  if (raw.footer?.text) d.footer = { text: raw.footer.text, iconURL: raw.footer.iconURL || raw.footer.icon_url };
  if (raw.thumbnail?.url) d.thumbnail = raw.thumbnail.url;
  if (raw.image?.url) d.image = raw.image.url;
  if (raw.timestamp) d.timestamp = true;
  if (raw.color != null) d.color = raw.color;
  for (const f of raw.fields || []) d.fields.push({ name: f.name, value: f.value, inline: !!f.inline });
  return d;
}

const urlOrVar = (s) => (/^\((user\.avatar|user\.pic|user\.banner|guild\.icon)\)$/i.test((s || '').trim()) ? s.trim() : parseUrl(s));

const quote = (text) => `« ${clean(String(text).replace(/\s+/g, ' '), 60)} »`;
const msgLine = (m) => {
  if (m?.type === 'normal' && m.content) return quote(m.content);
  if (m?.type === 'embed' && m.embed && hasContent(m.embed)) return `embed ${quote(m.embed.title || m.embed.description || 'sans titre')}`;
  return '*à écrire*';
};
const delLine = (m) => (m?.del ? `après ${span(m.del)}` : 'jamais');
const normalizeDraft = (raw) => {
  const draft = structuredClone(raw && typeof raw === 'object' ? raw : {});
  draft.msg = { ...MSG(), ...(draft.msg && typeof draft.msg === 'object' ? draft.msg : {}) };
  draft.dm = { ...MSG(), ...(draft.dm && typeof draft.dm === 'object' ? draft.dm : {}) };
  return draft;
};

function render(sess, guild) {
  const d = sess.draft;
  const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
  const row = (...x) => new ActionRowBuilder().addComponents(...x);
  const c = new ContainerBuilder();
  const part = (title, lines, on, id) => c.addSeparatorComponents(sep()).addSectionComponents(new SectionBuilder()
    .addTextDisplayComponents(td([`**${title}**`, ...lines, `**État :** ${on ? 'activé' : 'désactivé'}`].join('\n')))
    .setButtonAccessory(button(id, on ? 'Désactiver' : 'Activer')));

  c.addTextDisplayComponents(td(`## Arrivées\n-# Variables des messages : commande \`${require('./owner').guildPrefix(guild?.id)}variables\`.`));
  if (sess.view === 'channel') {
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td('**Salon du message de bienvenue**'))
      .addActionRowComponents(row(new ChannelSelectMenuBuilder().setCustomId('jst_channel').setPlaceholder('Choisis le salon du message de bienvenue')
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(1).setMaxValues(1)))
      .addActionRowComponents(row(button('jst_back', 'Retour')));
  } else if (sess.view === 'type') {
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(`**Message ${sess.target === 'dm' ? 'en privé' : 'dans le serveur'}**\n-# Un message simple, ou un embed avec titre et image.`))
      .addActionRowComponents(row(button('jst_type_normal', 'Message simple'), button('jst_type_embed', 'Embed'), button('jst_back', 'Retour')));
  } else {
    part('Dans le serveur', [`**Salon :** ${d.channelId ? `<#${d.channelId}>` : '*à choisir*'}`, `**Message :** ${msgLine(d.msg)}`, `**Supprimé :** ${delLine(d.msg)}`], d.enabled, 'jst_tsrv');
    part('En message privé', [`**Message :** ${msgLine(d.dm)}`, `**Supprimé :** ${delLine(d.dm)}`], d.dmEnabled, 'jst_tdm');
    const menu = new StringSelectMenuBuilder().setCustomId('jst_menu').setPlaceholder('Modifier').addOptions(
      [['channel', 'Salon du serveur'], ['msg', 'Message dans le serveur'], ['del', 'Suppression dans le serveur'], ['dm', 'Message en privé'], ['dmdel', 'Suppression en privé'], ['refresh', 'Actualiser le menu']]
        .map(([value, label]) => ({ value, label })));
    c.addSeparatorComponents(sep()).addActionRowComponents(row(menu)).addActionRowComponents(row(button('jst_save', 'Enregistrer')));
  }
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

async function open(message) {
  const draft = normalizeDraft(store.get(message.guild.id, KEY, DEFAULTS));
  const sess = { userId: message.author.id, draft, view: 'main', target: 'msg' };
  const sent = await message.channel.send(render(sess, message.guild)).catch((e) => console.error(e));
  if (sent) remember(sessions, sent.id, sess);
}

function renderBuilder(bs, member) {
  const menu = new StringSelectMenuBuilder().setCustomId('jse_menu').setPlaceholder('Que veux-tu modifier ?').addOptions(
    new StringSelectMenuOptionBuilder().setLabel('Actualiser le menu').setValue('refresh'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier le titre').setValue('title'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier la description').setValue('description'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier l\'auteur').setValue('author'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier le pied de page').setValue('footer'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier la vignette').setValue('thumbnail'),
    new StringSelectMenuOptionBuilder().setLabel('Afficher ou cacher la date').setValue('timestamp'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier l\'image').setValue('image'),
    new StringSelectMenuOptionBuilder().setLabel('Modifier la couleur').setValue('color'),
    new StringSelectMenuOptionBuilder().setLabel('Ajouter un champ').setValue('addfield'),
    new StringSelectMenuOptionBuilder().setLabel('Supprimer un champ').setValue('rmfield'),
    new StringSelectMenuOptionBuilder().setLabel('Copier un embed existant').setValue('copy'),
  );
  return {
    embeds: [toEmbed(bs.data, member, true)],
    components: [
      new ActionRowBuilder().addComponents(menu),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('jse_destroy').setLabel('Fermer').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('jse_validate').setLabel('Valider').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('jse_delete').setLabel('Retirer le message').setStyle(ButtonStyle.Primary),
      ),
    ],
    allowedMentions: NO_MENTIONS,
  };
}

const T = 'Message de bienvenue';
function builderModal(kind, d) {
  switch (kind) {
    case 'title': return modal('jse_m_title', T, [
      ['Titre de l\'embed ?', short('title', false, { max: 256, placeholder: 'Titre', value: d.title })],
      ['Lien du titre ? (non obligatoire)', short('url', false, { max: 512, placeholder: 'Lien', value: d.url })],
    ]);
    case 'description': return modal('jse_m_description', T, [
      ['Description de l\'embed ?', paragraph('description', false, { max: 4000, placeholder: 'Bienvenue (user.mention) sur (guild.name)', value: d.description })],
    ]);
    case 'author': return modal('jse_m_author', T, [
      ['Nom de l\'auteur ?', short('name', false, { max: 256, placeholder: 'Nom', value: d.author?.name })],
      ['Icône de l\'auteur ? (lien ou (user.avatar))', short('icon', false, { max: 512, placeholder: 'Lien', value: d.author?.iconURL })],
    ]);
    case 'footer': return modal('jse_m_footer', T, [
      ['Texte du footer ?', short('text', false, { max: 2048, placeholder: 'Texte', value: d.footer?.text })],
      ['Icône du footer ? (lien ou (guild.icon))', short('icon', false, { max: 512, placeholder: 'Lien', value: d.footer?.iconURL })],
    ]);
    case 'thumbnail': return modal('jse_m_thumbnail', T, [
      ['Thumbnail ? (lien ou (user.avatar))', short('url', false, { max: 512, placeholder: 'Lien (vide pour retirer)', value: d.thumbnail })],
    ]);
    case 'image': return modal('jse_m_image', T, [
      ['Image ? (lien ou (user.avatar))', short('url', false, { max: 512, placeholder: 'Lien (vide pour retirer)', value: d.image })],
    ]);
    case 'color': return modal('jse_m_color', T, [
      ['Couleur hexadécimale (vide pour défaut)', short('color', false, { max: 7, placeholder: '#5865F2' })],
    ]);
    case 'addfield': return modal('jse_m_addfield', T, [
      ['Nom du champ', short('name', true, { max: 256, placeholder: 'Nom' })],
      ['Contenu du champ', paragraph('value', true, { max: 1024, placeholder: 'Valeur' })],
      ['Affichage en ligne', radio('inline', [
        ['no', 'Non', 'Le champ prend toute la largeur'],
        ['yes', 'Oui', 'Le champ est affiché à côté des autres'],
      ])],
    ]);
    case 'rmfield': return modal('jse_m_rmfield', T, [
      ['Numéro du champ à supprimer', short('n', true, { max: 2, placeholder: '1' })],
    ]);
    case 'copy': return modal('jse_m_copy', T, [
      ['ID du message (même salon)', short('id', true, { max: 25, placeholder: '123456789012345678' })],
    ]);
  }
}

function applyEdit(bs, member, mutate) {
  const next = structuredClone(bs.data);
  next.fields ??= [];
  const err = mutate(next);
  if (err) return err;
  if (toEmbed(next, member).length > 6000) return 'L\'embed dépasse la limite de 6000 caractères.';
  bs.data = next;
  return null;
}

async function builderInteraction(interaction) {
  const bs = builders.get(interaction.message?.id);
  if (!bs) return interaction.reply(ephemeral('Ce constructeur a expiré, relance la commande.'));
  if (interaction.user.id !== bs.userId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  const member = interaction.member;
  const fail = (m) => interaction.reply(ephemeral(m));

  if (interaction.isStringSelectMenu()) {
    const v = interaction.values[0];
    if (v === 'refresh') return interaction.update(renderBuilder(bs, member));
    if (v === 'timestamp') {
      bs.data.timestamp = !bs.data.timestamp;
      return interaction.update(renderBuilder(bs, member));
    }
    return interaction.showModal(builderModal(v, bs.data));
  }

  if (interaction.isButton()) {
    const panelSess = sessions.get(bs.panelId);
    const closeBuilder = async () => {
      builders.delete(interaction.message.id);
      await interaction.message.delete().catch(() => {});
    };
    const refreshPanel = async () => {
      if (!panelSess) return;
      panelSess.view = 'main';
      const pm = await interaction.channel.messages.fetch(bs.panelId).catch(() => null);
      await pm?.edit(render(panelSess, interaction.guild)).catch(() => {});
    };

    switch (interaction.customId) {
      case 'jse_destroy':
        await interaction.deferUpdate();
        return closeBuilder();
      case 'jse_validate':
        if (!hasContent(bs.data)) return fail('L\'embed est vide : ajoute au moins un titre, une description ou un champ.');
        if (!panelSess) return fail('Le panneau a expiré, relance la commande.');
        await interaction.deferUpdate();
        Object.assign(panelSess.draft[bs.target], { type: 'embed', content: '', embed: structuredClone(bs.data) });
        await refreshPanel();
        await closeBuilder();
        return interaction.followUp(ephemeral('Nouveau message de bienvenue enregistré avec succès. Pense à cliquer sur Enregistrer.'));
      case 'jse_delete':
        if (!panelSess) return fail('Le panneau a expiré, relance la commande.');
        await interaction.deferUpdate();
        Object.assign(panelSess.draft[bs.target], { type: null, content: '', embed: null });
        await refreshPanel();
        await closeBuilder();
        return interaction.followUp(ephemeral('Message de bienvenue supprimé. Pense à cliquer sur Enregistrer.'));
    }
    return;
  }

  if (interaction.isModalSubmit()) {
    const f = interaction.fields;
    const val = (id) => f.getTextInputValue(id).trim();
    let err = null;

    switch (interaction.customId) {
      case 'jse_m_title': {
        const url = val('url');
        if (url && !parseUrl(url)) return fail('Lien invalide.');
        err = applyEdit(bs, member, (d) => { d.title = val('title') || undefined; d.url = url ? parseUrl(url) : undefined; });
        break;
      }
      case 'jse_m_description':
        err = applyEdit(bs, member, (d) => { d.description = val('description') || undefined; });
        break;
      case 'jse_m_author': case 'jse_m_footer': {
        const isAuthor = interaction.customId === 'jse_m_author';
        const icon = val('icon');
        if (icon && !urlOrVar(icon)) return fail('Lien d\'icône invalide.');
        const text = val(isAuthor ? 'name' : 'text');
        err = applyEdit(bs, member, (d) => {
          const v = text ? (isAuthor ? { name: text } : { text }) : undefined;
          if (v && icon) v.iconURL = urlOrVar(icon);
          d[isAuthor ? 'author' : 'footer'] = v;
        });
        break;
      }
      case 'jse_m_thumbnail': case 'jse_m_image': {
        const url = val('url');
        if (url && !urlOrVar(url)) return fail('Lien invalide.');
        const key = interaction.customId === 'jse_m_thumbnail' ? 'thumbnail' : 'image';
        err = applyEdit(bs, member, (d) => { d[key] = url ? urlOrVar(url) : undefined; });
        break;
      }
      case 'jse_m_color': {
        const raw = val('color');
        const c = raw ? parseColor(raw) : null;
        if (raw && c === null) return fail('Couleur invalide, exemple : #5865F2');
        err = applyEdit(bs, member, (d) => { d.color = c ?? undefined; });
        break;
      }
      case 'jse_m_addfield':
        err = applyEdit(bs, member, (d) => {
          if (d.fields.length >= 25) return '25 champs au plus.';
          d.fields.push({ name: val('name'), value: val('value'), inline: f.getRadioGroup('inline') === 'yes' });
        });
        break;
      case 'jse_m_rmfield': {
        const n = Number(val('n'));
        err = applyEdit(bs, member, (d) => {
          if (!Number.isInteger(n) || n < 1 || n > d.fields.length) return `Numéro invalide (nombre de champs actuel : ${d.fields.length}).`;
          d.fields.splice(n - 1, 1);
        });
        break;
      }
      case 'jse_m_copy': {
        const target = await interaction.channel.messages.fetch(val('id')).catch(() => null);
        if (!target) return fail('Message introuvable dans ce salon.');
        if (!target.embeds.length) return fail('Ce message ne contient aucun embed.');
        const copy = fromEmbed(target.embeds[0].toJSON());
        err = applyEdit(bs, member, (d) => { Object.keys(d).forEach((k) => delete d[k]); Object.assign(d, copy); });
        break;
      }
      default: return;
    }
    if (err) return fail(err);
    return interaction.update(renderBuilder(bs, member));
  }
}

const parseDelay = (raw) => {
  const s = raw.trim().toLowerCase();
  if (['off', '0', 'non', 'desactive', 'désactivé'].includes(s)) return 0;
  const m = s.match(/^(\d+)\s*(s|m)?$/);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === 'm' ? 60 : 1);
  return n >= 1 && n <= 3600 ? n : null;
};

async function handle(interaction) {
  if (interaction.customId.startsWith('jse_')) return builderInteraction(interaction);

  const sess = sessions.get(interaction.message?.id);
  if (!sess) return interaction.reply(ephemeral('Cette session a expiré, relance la commande.'));
  if (interaction.user.id !== sess.userId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  const d = sess.draft;
  const refresh = () => interaction.update(render(sess, interaction.guild));
  const label = () => (sess.target === 'dm' ? 'en MP' : 'du serveur');

  if (interaction.isStringSelectMenu()) {
    const v = interaction.values[0];
    if (v === 'refresh') { sess.view = 'main'; return refresh(); }
    if (v === 'channel') { sess.view = 'channel'; return refresh(); }
    if (v === 'msg' || v === 'dm') { sess.target = v; sess.view = 'type'; return refresh(); }
    if (v === 'del' || v === 'dmdel') {
      sess.target = v === 'del' ? 'msg' : 'dm';
      return interaction.showModal(modal('jst_m_del', T, [
        ['Supprimer le message ?', short('delay', true, { max: 10, placeholder: 'Exemple : 5s/off' })],
      ]));
    }
    return;
  }

  if (interaction.isChannelSelectMenu()) {
    d.channelId = interaction.values[0];
    sess.view = 'main';
    return refresh();
  }

  if (interaction.isButton()) {
    switch (interaction.customId) {
      case 'jst_back': sess.view = 'main'; return refresh();
      case 'jst_save':
        store.set(interaction.guild.id, KEY, structuredClone(d));
        if (!d.enabled && d.channelId && d.msg?.type) return interaction.reply(ephemeral('Enregistré. Le message dans le serveur est désactivé : clique sur « Activer » à côté de lui.'));
        if (!d.dmEnabled && d.dm?.type) return interaction.reply(ephemeral('Enregistré. Le message privé est désactivé : clique sur « Activer » à côté de lui.'));
        return interaction.reply(ephemeral('C’est enregistré.'));
      case 'jst_tsrv':
        if (!d.enabled && (!d.channelId || !d.msg?.type)) return interaction.reply(ephemeral('Configure d\'abord un salon et un message de bienvenue.'));
        d.enabled = !d.enabled;
        return refresh();
      case 'jst_tdm':
        if (!d.dmEnabled && !d.dm?.type) return interaction.reply(ephemeral('Configure d\'abord un message de bienvenue en MP.'));
        d.dmEnabled = !d.dmEnabled;
        return refresh();
      case 'jst_type_normal':
        return interaction.showModal(modal('jst_m_text', T, [
          ['Le message de bienvenue', paragraph('content', true, {
            max: 2000,
            placeholder: 'Exemple : Bienvenue (user.mention), Nous sommes maintenant (guild.members) membres sur le serveur',
            value: d[sess.target].type === 'normal' ? d[sess.target].content : '',
          })],
        ]));
      case 'jst_type_embed': {
        const cur = d[sess.target];
        const bs = { userId: sess.userId, panelId: interaction.message.id, target: sess.target, data: cur.type === 'embed' && cur.embed ? structuredClone(cur.embed) : { fields: [] } };
        bs.data.fields ??= [];
        await interaction.reply(renderBuilder(bs, interaction.member));
        const m = await interaction.fetchReply();
        remember(builders, m.id, bs);
        return;
      }
    }
    return;
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === 'jst_m_text') {
      const content = interaction.fields.getTextInputValue('content').trim();
      if (!content) return interaction.reply(ephemeral('Message vide.'));
      Object.assign(d[sess.target], { type: 'normal', content, embed: null });
      sess.view = 'main';
      await refresh();
      return interaction.followUp(ephemeral('Nouveau message de bienvenue enregistré avec succès. Pense à cliquer sur Enregistrer.'));
    }
    if (interaction.customId === 'jst_m_del') {
      const n = parseDelay(interaction.fields.getTextInputValue('delay'));
      if (n === null) return interaction.reply(ephemeral('Format invalide. Exemple : 5s, 2m ou off (maximum 1h).'));
      d[sess.target].del = n;
      sess.view = 'main';
      return refresh();
    }
  }
}

async function onInteraction(interaction) {
  const isBuilder = interaction.customId.startsWith('jse_');
  const panelId = isBuilder ? builders.get(interaction.message?.id)?.panelId : interaction.message?.id;
  try {
    return await handle(interaction);
  } finally {
    const sess = panelId && sessions.get(panelId);
    if (sess && sess.userId === interaction.user.id && interaction.guild && interaction.customId !== 'jst_save') {
      store.set(interaction.guild.id, KEY, structuredClone(sess.draft));
    }
  }
}

function payloadFor(m, member) {
  if (!m) return null;
  const allowedMentions = { parse: [], users: [member.id] };
  if (m.type === 'normal' && m.content) return { content: replaceVars(m.content, member).slice(0, 2000), allowedMentions };
  if (m.type === 'embed' && m.embed && hasContent(m.embed)) return { embeds: [toEmbed(m.embed, member)], allowedMentions };
  return null;
}

async function deliver(send, m, member) {
  const payload = payloadFor(m, member);
  if (!payload) return false;
  const sent = await send(payload).catch((e) => { if (e?.code !== 50007) console.error('[joinsettings] envoi impossible :', e); return null; });
  if (sent && m.del) setTimeout(() => sent.delete().catch(() => {}), m.del * 1000);
  return !!sent;
}

// (user.banner) demande un appel API : on ne le fait que si le message l'utilise
const needsBanner = (m) => /\(user\.banner\)/i.test(JSON.stringify(m || {}));

async function onJoin(member) {
  const tag = `[joinsettings] ${member.user.username} a rejoint ${member.guild.name} :`;
  const cfg = store.peek(member.guild.id, KEY);
  if (!cfg) return console.log(`${tag} aucun paramètre enregistré (lancez +joinsettings).`);
  if (!cfg.enabled) console.log(`${tag} message désactivé (clique sur « Activer » dans +joinsettings).`);
  else if (!cfg.channelId) console.log(`${tag} aucun salon choisi.`);
  else {
    const ch = member.guild.channels.cache.get(cfg.channelId) || await member.guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!ch?.isTextBased()) console.log(`${tag} salon introuvable (${cfg.channelId}).`);
    else if (!payloadFor(cfg.msg, member)) console.log(`${tag} aucun message de bienvenue configuré.`);
    else {
      if (needsBanner(cfg.msg)) await member.user.fetch(true).catch(() => {});
      const ok = await deliver((p) => ch.send(p), cfg.msg, member);
      console.log(ok ? `${tag} message de bienvenue envoyé dans #${ch.name}.` : `${tag} échec de l'envoi dans #${ch.name} (voir l'erreur ci-dessus).`);
    }
  }
  if (cfg.dmEnabled && !member.user.bot && payloadFor(cfg.dm, member)) {
    if (needsBanner(cfg.dm)) await member.user.fetch(true).catch(() => {});
    await deliver((p) => member.send(p), cfg.dm, member);
  }
}

async function openInteraction(interaction) {
  const draft = normalizeDraft(store.get(interaction.guild.id, KEY, DEFAULTS));
  const sess = { userId: interaction.user.id, draft, view: 'main', target: 'msg' };
  await interaction.reply(render(sess, interaction.guild));
  const sent = await interaction.fetchReply();
  remember(sessions, sent.id, sess);
}

function preview(member) {
  const cfg = store.peek(member.guild.id, KEY);
  const msg = cfg?.msg || DEFAULTS.msg;
  return payloadFor(msg, member);
}

module.exports = { open, openInteraction, preview, renderVariables, onInteraction, onJoin, replaceVars };
