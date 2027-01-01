// +botconfig : Profile Builder du bot, pour les owners du bot et la whitelist (data/botprofile.json).
// Accroché à tous les bots par guildconf.attach (utils/guildconf.js).
const fs = require('fs');
const path = require('path');
const { Events, SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, SectionBuilder, ThumbnailBuilder, TextDisplayBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, LabelBuilder, FileUploadBuilder, ActivityType, MessageFlags, ContainerBuilder, SeparatorBuilder } = require('discord.js');

const V2 = MessageFlags.IsComponentsV2;
const td = content => new TextDisplayBuilder().setContent(content);
const sep = () => new SeparatorBuilder();
const eph = content => ({ components: [new ContainerBuilder().addTextDisplayComponents(td(content))], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

const TYPES = { Custom: ActivityType.Custom, Playing: ActivityType.Playing, Listening: ActivityType.Listening, Watching: ActivityType.Watching, Competing: ActivityType.Competing };
const TYPE_LABEL = { Playing: 'En jeu', Streaming: 'En stream', Listening: 'En écoute', Watching: 'Regarde', Competing: 'En compétition' };
const PRESENCE_LABEL = { online: 'En ligne', idle: 'Inactif', dnd: 'Ne pas déranger', invisible: 'Hors ligne' };
const PRESENCE_EMOJI = { online: '🟢', idle: '🟡', dnd: '🔴', invisible: '⚫' };
const TYPE_EMOJI = { Playing: '🎮', Streaming: '🟣', Listening: '🎧', Watching: '👀', Competing: '🏆' };
const OWN = new Set(['Coin', 'Gestion', 'Gestion publique']); // bots qui ont déjà leur propre +botconfig
const timers = new Map();

const botowners = () => require('./botowners');
const fileOf = dir => path.join(dir, 'data', 'botprofile.json');

function state(dir) {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(fileOf(dir), 'utf8')); } catch {}
  const s = raw && typeof raw === 'object' ? raw : {};
  s.wl = Array.isArray(s.wl) ? [...new Set(s.wl.map(String).filter(Boolean))] : [];
  let cfg = {};
  try { delete require.cache[require.resolve(path.join(dir, 'config.js'))]; cfg = require(path.join(dir, 'config.js')) || {}; } catch {}
  const st = cfg.status || {};
  s.status = { presence: s.status?.presence || st.presence || 'online', type: s.status?.type || st.type || 'Watching', text: s.status?.text ?? st.text ?? '', custom: false };
  s.rotation = s.rotation === true;
  return s;
}
function save(dir, s) {
  try {
    const f = fileOf(dir);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(`${f}.tmp`, JSON.stringify({ wl: s.wl, status: s.status, rotation: s.rotation }, null, 2));
    fs.renameSync(`${f}.tmp`, f);
  } catch (e) { console.error('[botconfig] sauvegarde :', e.message); }
}

function isOwner(sub, dir, userId) {
  try { return botowners().isOwner(sub, dir, userId); } catch { return false; }
}
function canUse(sub, dir, userId) {
  return isOwner(sub, dir, userId) || state(dir).wl.includes(String(userId));
}

function applyStatus(client, st) {
  const activities = [];
  if (st.text) {
    if (st.type === 'Streaming') activities.push({ name: st.text, type: ActivityType.Streaming, url: 'https://www.twitch.tv/discord' });
    else if (st.type === 'Custom') activities.push({ name: 'Custom Status', state: st.text, type: ActivityType.Custom });
    else activities.push({ name: st.text, type: TYPES[st.type] ?? ActivityType.Playing });
  }
  try { client.user.setPresence({ status: st.presence, activities }); } catch (e) { console.error('[botconfig] statut :', e.message); }
}
function stopRotation(client) {
  const id = client.user?.id || 'client';
  const t = timers.get(id);
  if (t) { clearInterval(t); timers.delete(id); }
}
function syncRotation(client, dir) {
  stopRotation(client);
  if (!state(dir).rotation) return;
  const id = client.user?.id || 'client';
  const order = ['Playing', 'Listening', 'Watching', 'Competing'];
  const t = setInterval(() => {
    if (client.ws?.destroyed) return stopRotation(client);
    const s = state(dir);
    s.status.type = order[(order.indexOf(s.status.type) + 1) % order.length];
    applyStatus(client, s.status);
    save(dir, s);
  }, 30000);
  if (t.unref) t.unref();
  timers.set(id, t);
}

function render(client, dir) {
  const s = state(dir);
  const st = s.status;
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
    .addSectionComponents(sectionBtn('Biographie', bio.slice(0, 300), round('bp:bio', '✏️')))
    .addSectionComponents(sectionBtn('Présence', PRESENCE_LABEL[st.presence] || st.presence, round('bp:presence', PRESENCE_EMOJI[st.presence] || '🟢', true)))
    .addSectionComponents(sectionBtn("Type d'activité", TYPE_LABEL[st.type] || st.type, round('bp:type', TYPE_EMOJI[st.type] || '🎮', true)))
    .addSectionComponents(sectionBtn('Rotation automatique', s.rotation ? 'Activée' : 'Désactivée', round('bp:rotation', s.rotation ? '✅' : '❌')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`**Texte configuré**\n${st.text || 'Aucun texte'}`))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('bp:name').setLabel('Modifier le nom').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('bp:avatar').setLabel("Modifier l'avatar").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('bp:banner').setLabel('Modifier la bannière').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('bp:status').setLabel('Modifier le statut').setStyle(ButtonStyle.Secondary),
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

function modal(kind, client, dir) {
  const m = (id, title) => new ModalBuilder().setCustomId(id).setTitle(title);
  const lbl = text => new LabelBuilder().setLabel(text);
  switch (kind) {
    case 'bio':
      return m('bp_m:bio', 'Profile builder').addLabelComponents(
        lbl('Nouvelle bio du bot').setTextInputComponent(shortInput('bio', true, { paragraph: true, max: 400, value: client.application?.description })));
    case 'name':
      return m('bp_m:name', 'Profile builder').addLabelComponents(
        lbl('Nouveau nom du bot').setTextInputComponent(shortInput('name', true, { max: 32, value: client.user.username })));
    case 'avatar':
      return m('bp_m:avatar', 'Profile builder').addLabelComponents(
        lbl('Nouvel avatar').setFileUploadComponent(new FileUploadBuilder().setCustomId('file').setMinValues(1).setMaxValues(1).setRequired(true)));
    case 'banner':
      return m('bp_m:banner', 'Profile builder').addLabelComponents(
        lbl('Nouvelle bannière').setFileUploadComponent(new FileUploadBuilder().setCustomId('file').setMinValues(1).setMaxValues(1).setRequired(true)));
    case 'status': {
      const s = state(dir).status;
      const opt = (v, l, cur) => new StringSelectMenuOptionBuilder().setValue(v).setLabel(l).setDefault(cur === v);
      return m('bp_m:status', 'Profil du bot').addLabelComponents(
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

async function handleInteraction(i, client, sub, dir) {
  const id = i.customId || '';
  const allowed = canUse(sub, dir, i.user?.id);
  if (id.startsWith('bp:')) {
    if (!allowed) return i.reply(eph('Seuls les owners du bot et la whitelist peuvent ouvrir ce panneau.')).catch(() => {});
    const action = id.split(':')[1];
    if (action === 'rotation') {
      const s = state(dir);
      s.rotation = !s.rotation;
      save(dir, s);
      syncRotation(client, dir);
      return i.update(render(client, dir));
    }
    const m = modal(action, client, dir);
    if (m) return i.showModal(m);
    return i.deferUpdate().catch(() => {});
  }
  if (id.startsWith('bp_m:')) {
    if (!allowed) return i.reply(eph('Seuls les owners du bot et la whitelist peuvent modifier le profil.')).catch(() => {});
    const kind = id.split(':')[1];
    const f = i.fields;
    await i.deferUpdate().catch(() => {});
    try {
      if (kind === 'bio') await client.application.edit({ description: f.getTextInputValue('bio') });
      else if (kind === 'name') await client.user.setUsername(f.getTextInputValue('name'));
      else if (kind === 'avatar' || kind === 'banner') {
        const file = f.getUploadedFiles('file')?.first();
        if (!file) return i.followUp(eph('Aucun fichier reçu.'));
        if (file.contentType && !file.contentType.startsWith('image/')) return i.followUp(eph('Le fichier doit être une image.'));
        if (kind === 'avatar') await client.user.setAvatar(file.url);
        else await client.user.setBanner(file.url);
      } else if (kind === 'status') {
        const s = state(dir);
        const presence = f.getStringSelectValues('presence')[0];
        const type = f.getStringSelectValues('type')[0];
        if (PRESENCE_LABEL[presence]) s.status.presence = presence;
        if (TYPE_LABEL[type]) s.status.type = type;
        s.status.text = (f.getTextInputValue('text') || '').trim();
        applyStatus(client, s.status);
        save(dir, s);
      }
    } catch (e) {
      return i.followUp(eph(`Modification impossible : ${e?.message || 'erreur inconnue'}`)).catch(() => {});
    }
    return i.editReply(render(client, dir)).catch(() => {});
  }
  return false;
}

function prefixOf(client, dir, gid) {
  try {
    const owner = require(path.join(dir, 'src/owner.js'));
    if (typeof owner.guildPrefix === 'function') { const p = owner.guildPrefix(gid); if (p) return String(p); }
  } catch {}
  try {
    const f = path.join(dir, 'src/settings.js');
    if (fs.existsSync(f)) { const p = require(f).getPrefix?.(gid); if (p) return String(p); }
  } catch {}
  try {
    const p = client.db?.prefix?.[gid] || client.db?.prefixes?.[gid];
    if (p) return String(p);
  } catch {}
  try { delete require.cache[require.resolve(path.join(dir, 'config.js'))]; return String(require(path.join(dir, 'config.js')).prefix || ''); } catch { return ''; }
}

function targetId(raw) {
  const m = /^<@!?(\d{17,20})>$|^(\d{17,20})$/.exec(String(raw || '').trim());
  return m ? (m[1] || m[2]) : null;
}

function wlCard(title, body) {
  return { components: [new ContainerBuilder().addTextDisplayComponents(td(`## ${title}`)).addSeparatorComponents(sep()).addTextDisplayComponents(td(body))], flags: V2, allowedMentions: { parse: [] } };
}

function runWl(sub, dir, userId, p, args) {
  if (!isOwner(sub, dir, userId)) return eph('Seuls les owners du bot peuvent gérer la whitelist.');
  const s = state(dir);
  const use = `\`${p}botconfig wl add @membre\` · \`${p}botconfig wl remove @membre\` · \`${p}botconfig wl list\` · \`${p}botconfig wl clear\``;
  const action = String(args[1] || 'list').toLowerCase();
  if (action === 'list' || action === 'liste') {
    const owners = [...new Set([sub?.ownerId, ...botowners().list(dir)].filter(Boolean).map(String))];
    return wlCard('Botconfig : accès', `**Owners du bot :** ${owners.length ? owners.map(id => `<@${id}>`).join(' ') : 'Aucun'}\n**Whitelist :** ${s.wl.length ? s.wl.map(id => `<@${id}>`).join(' ') : 'Aucun'}\n\n-# ${use}`);
  }
  if (action === 'add' || action === 'ajouter') {
    const id = targetId(args[2]);
    if (!id) return eph(`Membre introuvable.\n-# Utilisation : \`${p}botconfig wl add @membre\``);
    if (s.wl.includes(id)) return eph(`<@${id}> est déjà dans la whitelist.`);
    s.wl.push(id); save(dir, s);
    return wlCard('Whitelist', `<@${id}> peut maintenant utiliser \`${p}botconfig\`.`);
  }
  if (action === 'remove' || action === 'retirer' || action === 'del') {
    const id = targetId(args[2]);
    if (!id) return eph(`Membre introuvable.\n-# Utilisation : \`${p}botconfig wl remove @membre\``);
    if (!s.wl.includes(id)) return eph(`<@${id}> n'est pas dans la whitelist.`);
    s.wl = s.wl.filter(x => x !== id); save(dir, s);
    return wlCard('Whitelist', `<@${id}> n'est plus dans la whitelist.`);
  }
  if (action === 'clear' || action === 'vider') {
    s.wl = []; save(dir, s);
    return wlCard('Whitelist', 'La whitelist a été vidée.');
  }
  return eph(`Action inconnue.\n-# ${use}`);
}

// Réponse à « <préfixe>botconfig ... » : renvoie le message à envoyer, ou null si ce n'est pas pour nous.
function run(client, sub, dir, userId, p, args) {
  // Bots qui ont déjà leur propre +botconfig : les owners passent par le leur, nous servons la whitelist.
  if (OWN.has(sub?.product) && isOwner(sub, dir, userId)) return null;
  if (!canUse(sub, dir, userId)) {
    if (OWN.has(sub?.product)) return null; // le bot a son propre refus
    return eph('Seuls les owners du bot et la whitelist peuvent utiliser botconfig.');
  }
  if (String(args[0] || '').toLowerCase() === 'wl') return runWl(sub, dir, userId, p, args);
  return render(client, dir);
}

function slash(sub, dir) {
  return {
    data: new SlashCommandBuilder().setName('botconfig').setDescription('Profile Builder du bot (owners et whitelist)')
      .addStringOption(o => o.setName('action').setDescription('Ouvrir le panneau ou gérer la whitelist').addChoices({ name: 'Panneau', value: 'open' }, { name: 'Whitelist', value: 'wl' }))
      .addStringOption(o => o.setName('wl').setDescription('add, remove, list ou clear').addChoices(...['add', 'remove', 'list', 'clear'].map(v => ({ name: v, value: v }))))
      .addUserOption(o => o.setName('membre').setDescription('Membre pour la whitelist')),
    async execute(i, client) {
      const action = i.options?.getString?.('action') || 'open';
      const args = action === 'wl' ? ['wl', i.options.getString('wl') || 'list', i.options.getUser('membre')?.id || ''] : [];
      const payload = run(client, sub, dir, i.user.id, '/', args) || eph('Action impossible.');
      return i.reply(payload);
    },
  };
}

function attach(client, sub, dir) {
  if (!client || !sub || !dir || client.__glowBotProfile) return;
  client.__glowBotProfile = true;
  try { if (client.commands && !client.commands.has('botconfig')) client.commands.set('botconfig', slash(sub, dir)); } catch {}
  client.on(Events.InteractionCreate, async i => {
    if (!(i.customId || '').startsWith('bp')) return;
    if (!(i.isButton?.() || i.isModalSubmit?.())) return;
    try { await handleInteraction(i, client, sub, dir); } catch (e) { console.error('[botconfig] interaction :', e); }
  });
  client.on(Events.MessageCreate, async message => {
    try {
      if (!message.guild || message.author?.bot) return;
      const content = message.content || '';
      if (!/botconfig/i.test(content)) return;
      const p = prefixOf(client, dir, message.guild.id);
      if (!p || !content.toLowerCase().startsWith(`${p}botconfig`.toLowerCase())) return;
      const args = content.slice(p.length).trim().split(/\s+/);
      if (String(args.shift() || '').toLowerCase() !== 'botconfig') return;
      const payload = run(client, sub, dir, message.author.id, p, args);
      if (!payload) return;
      return await message.channel.send(payload).catch(() => null);
    } catch (e) { console.error('[botconfig] message :', e); }
  });
  // Statut gardé : réappliqué à la connexion si l'utilisateur l'a changé ici.
  if (client.isReady?.()) { const s = state(dir); applyStatus(client, s.status); syncRotation(client, dir); }
  else client.once(Events.ClientReady, () => {
    const s = state(dir);
    if (fs.existsSync(fileOf(dir))) { applyStatus(client, s.status); syncRotation(client, dir); }
  });
}

module.exports = { attach, run, render, state, canUse, isOwner, prefixOf };
