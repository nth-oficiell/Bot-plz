const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  SectionBuilder, ThumbnailBuilder, TextDisplayBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
  LabelBuilder, FileUploadBuilder, ActivityType, MessageFlags, ContainerBuilder, SeparatorBuilder
} = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const td = content => new TextDisplayBuilder().setContent(content);
const sep = () => new SeparatorBuilder();
const ephemeral = content => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(content))], flags: V2 | MessageFlags.Ephemeral });

const TYPES = { Custom: ActivityType.Custom, Playing: ActivityType.Playing, Listening: ActivityType.Listening, Watching: ActivityType.Watching, Competing: ActivityType.Competing };
const TYPE_LABEL = { Playing: 'En jeu', Streaming: 'En stream', Listening: 'En écoute', Watching: 'Regarde', Competing: 'En compétition' };
const PRESENCE_LABEL = { online: 'En ligne', idle: 'Inactif', dnd: 'Ne pas déranger', invisible: 'Hors ligne' };
const PRESENCE_EMOJI = { online: '🟢', idle: '🟡', dnd: '🔴', invisible: '⚫' };
const TYPE_EMOJI = { Playing: '🎮', Streaming: '🟣', Listening: '🎧', Watching: '👀', Competing: '🏆' };

const timers = new Map();

function state(client) {
  const db = client.db || (client.db = {});
  const cfgStatus = (client.config || {}).status || {};
  const bc = (db.botcfg ??= {});
  bc.status ??= {
    presence: cfgStatus.presence || 'online',
    type: cfgStatus.type || 'Watching',
    text: cfgStatus.text || '',
    custom: false
  };
  bc.rotation ??= false;
  return bc;
}

function applyStatus(client, st) {
  const activities = [];
  if (st.text) {
    if (st.type === 'Streaming') activities.push({ name: st.text, type: ActivityType.Streaming, url: 'https://www.twitch.tv/discord' });
    else if (st.type === 'Custom') activities.push({ name: 'Custom Status', state: st.text, type: TYPES.Custom });
    else activities.push({ name: st.text, type: TYPES[st.type] ?? ActivityType.Playing });
  }
  try { client.user.setPresence({ status: st.presence, activities }); } catch (e) { console.error('[status]', e); }
}

function stopRotation(client) {
  const id = client.user?.id || 'client';
  const t = timers.get(id);
  if (t) { clearInterval(t); timers.delete(id); }
}

function syncRotation(client) {
  stopRotation(client);
  const bc = state(client);
  if (!bc.rotation) return;
  const id = client.user?.id || 'client';
  const order = ['Playing', 'Listening', 'Watching', 'Competing'];
  timers.set(id, setInterval(() => {
    if (client.ws.destroyed) return stopRotation(client); // bot arrêté ou redémarré
    const st = state(client).status;
    st.type = order[(order.indexOf(st.type) + 1) % order.length];
    applyStatus(client, st);
    client.saveDB?.();
  }, 30000));
}

function start(client) {
  const bc = state(client), cfg = (client.config || {}).status, seen = JSON.stringify(cfg || null);
  // Statut changé sur le site depuis le dernier démarrage : il remplace celui gardé ici.
  if (cfg && bc.seen && bc.seen !== seen) Object.assign(bc.status, { presence: cfg.presence || 'online', type: cfg.type || 'Watching', text: cfg.text || '' });
  if (bc.seen !== seen) { bc.seen = seen; client.saveDB?.(); }
  applyStatus(client, bc.status);
  syncRotation(client);
  // Le manager applique son statut juste apres le demarrage : on remet celui choisi ensuite.
  const t = setTimeout(() => { try { applyStatus(client, state(client).status); } catch {} }, 2000);
  if (t.unref) t.unref();
}

function render(client) {
  const bc = state(client);
  const s = bc.status;
  const name = client.user.username;
  const bio = client.application?.description || 'Aucune biographie configurée';
  const round = (id, emoji, locked = false) => new ButtonBuilder().setCustomId(id).setEmoji(emoji).setStyle(ButtonStyle.Secondary).setDisabled(locked);
  const sectionBtn = (title, value, button) => new SectionBuilder()
    .addTextDisplayComponents(td(`**${title}**\n${value}`)).setButtonAccessory(button);

  const head = new SectionBuilder()
    .addTextDisplayComponents(td(`## ${name} - Profile Builder`))
    .addTextDisplayComponents(td("Configurez rapidement le profil, le statut et l'activité du bot."))
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(client.user.displayAvatarURL({ extension: 'png', size: 256 })));

  const c = new ContainerBuilder()
    .addSectionComponents(head)
    .addSeparatorComponents(sep())
    .addSectionComponents(sectionBtn('Biographie', bio.slice(0, 300), round('ow_bc:bio', '✏️')))
    .addSectionComponents(sectionBtn('Présence', PRESENCE_LABEL[s.presence] || s.presence, round('ow_bc:presence', PRESENCE_EMOJI[s.presence] || '🟢', true)))
    .addSectionComponents(sectionBtn("Type d'activité", TYPE_LABEL[s.type] || s.type, round('ow_bc:type', TYPE_EMOJI[s.type] || '🎮', true)))
    .addSectionComponents(sectionBtn('Rotation automatique', bc.rotation ? 'Activée' : 'Désactivée', round('ow_bc:rotation', bc.rotation ? '✅' : '❌')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`**Texte configuré**\n${s.text || 'Aucun texte'}`))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ow_bc:name').setLabel('Modifier le nom').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ow_bc:avatar').setLabel("Modifier l'avatar").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ow_bc:banner').setLabel('Modifier la bannière').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ow_bc:status').setLabel('Modifier le statut').setStyle(ButtonStyle.Secondary),
    ));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

const shortInput = (id, required, extra = {}) => {
  const t = new TextInputBuilder().setCustomId(id).setStyle(extra.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(required);
  if (extra.max) t.setMaxLength(extra.max);
  if (extra.placeholder) t.setPlaceholder(extra.placeholder);
  if (extra.value) t.setValue(String(extra.value).slice(0, extra.max || 4000));
  return t;
};

function botConfigModal(kind, client) {
  const m = (id, title) => new ModalBuilder().setCustomId(id).setTitle(title);
  const lbl = text => new LabelBuilder().setLabel(text);
  switch (kind) {
    case 'bio':
      return m('ow_bcm:bio', 'Profile builder').addLabelComponents(
        lbl('Nouvelle bio du bot').setTextInputComponent(shortInput('bio', true, { paragraph: true, max: 400, value: client.application?.description })));
    case 'name':
      return m('ow_bcm:name', 'Profile builder').addLabelComponents(
        lbl('Nouveau nom du bot').setTextInputComponent(shortInput('name', true, { max: 32, value: client.user.username })));
    case 'avatar':
      return m('ow_bcm:avatar', 'Profile builder').addLabelComponents(
        lbl('Nouvel avatar').setFileUploadComponent(new FileUploadBuilder().setCustomId('file').setMinValues(1).setMaxValues(1).setRequired(true)));
    case 'banner':
      return m('ow_bcm:banner', 'Profile builder').addLabelComponents(
        lbl('Nouvelle bannière').setFileUploadComponent(new FileUploadBuilder().setCustomId('file').setMinValues(1).setMaxValues(1).setRequired(true)));
    case 'status': {
      const s = state(client).status;
      const opt = (v, l, cur) => new StringSelectMenuOptionBuilder().setValue(v).setLabel(l).setDefault(cur === v);
      return m('ow_bcm:status', 'Profil du bot').addLabelComponents(
        lbl('Type de statut').setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('presence').setPlaceholder('Choisissez le statut')
          .addOptions(...Object.entries(PRESENCE_LABEL).map(([v, l]) => opt(v, l, s.presence)))),
        lbl("Type d'activité").setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId('type').setPlaceholder("Choisissez l'activité")
          .addOptions(...Object.entries(TYPE_LABEL).map(([v, l]) => opt(v, l, s.type)))),
        lbl('Texte du statut').setTextInputComponent(shortInput('text', false, { max: 128, placeholder: 'Exemple : =help', value: s.text })),
      );
    }
  }
  return null;
}

async function open(message, client) {
  return message.reply(render(client));
}

async function handleInteraction(i, client) {
  const id = i.customId;
  if (!id.startsWith('ow_bc:')) return;
  const action = id.split(':')[1];
  const bc = state(client);
  if (action === 'rotation') {
    bc.rotation = !bc.rotation;
    client.saveDB?.();
    syncRotation(client);
    return i.update(render(client));
  }
  const modal = botConfigModal(action, client);
  if (modal) return i.showModal(modal);
  if (i.isButton()) return i.deferUpdate().catch(() => {});
}

async function handleModal(i, client) {
  const kind = i.customId.split(':')[1];
  const f = i.fields;
  await i.deferUpdate(); // changer l'avatar, la bannière ou le nom peut dépasser 3 secondes
  try {
    if (kind === 'bio') await client.application.edit({ description: f.getTextInputValue('bio') });
    else if (kind === 'name') await client.user.setUsername(f.getTextInputValue('name'));
    else if (kind === 'avatar' || kind === 'banner') {
      const file = f.getUploadedFiles('file')?.first();
      if (!file) return i.followUp(ephemeral('Aucun fichier reçu.'));
      if (file.contentType && !file.contentType.startsWith('image/')) return i.followUp(ephemeral('Le fichier doit être une image.'));
      if (kind === 'avatar') await client.user.setAvatar(file.url);
      else await client.user.setBanner(file.url);
    } else if (kind === 'status') {
      const s = state(client).status;
      const presence = f.getStringSelectValues('presence')[0];
      const type = f.getStringSelectValues('type')[0];
      if (PRESENCE_LABEL[presence]) s.presence = presence;
      if (TYPE_LABEL[type]) s.type = type;
      s.text = (f.getTextInputValue('text') || '').trim();
      applyStatus(client, s);
      client.saveDB?.();
    }
  } catch (e) {
    return i.followUp(ephemeral(`Modification impossible : ${e.message || 'erreur inconnue'}`));
  }
  return i.editReply(render(client));
}

module.exports = { open, handleInteraction, handleModal, render, start, stopRotation, applyStatus, state };
