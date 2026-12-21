const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, StringSelectMenuBuilder, ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder, UserSelectMenuBuilder, MentionableSelectMenuBuilder, ChannelType, PermissionFlagsBits: P, MessageFlags,
} = require('discord.js');
const store = require('./store');
const permissions = require('./permissions');
const { td, sep, V2, GRAY, ContainerBuilder, modal, short } = require('./ui');
const { payload } = require('./core');
const box = (body, title = 'Vocaux temporaires') => payload({ title, body, ephemeral: true, footer: '© Glow Bots' });
const boxEdit = (body, title = 'Vocaux temporaires') => payload({ title, body, footer: '© Glow Bots' });

const KEY = 'tempvoice';
const NO_MENTIONS = { parse: [] };
const EPH = MessageFlags.Ephemeral;
const VOICE_TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];
const MAX_CHILDREN = 50;

// Commandes +pv désactivables
const PV_COMMANDS = [
  ['rename', '+pv rename <nom>'], ['set', '+pv set <visible/invisible>'], ['open/private', '+pv open/private'],
  ['add/del', '+pv add/del <membre/rôle>'], ['kick', '+pv kick <membre>'], ['mute', '+pv mute <membre>'],
  ['unmute', '+pv unmute <membre>'], ['deaf', '+pv deaf <membre>'], ['undeaf', '+pv undeaf <membre>'],
  ['kickall', '+pv kickall'], ['muteall', '+pv muteall'], ['unmuteall', '+pv unmuteall'], ['deafall', '+pv deafall'],
  ['undeafall', '+pv undeafall'], ['invite', '+pv invite <membre>'], ['limit', '+pv limit <nombre>'],
  ['close', '+pv close'], ['transfer', '+pv transfer <@membre>'],
];
// Action utilisée -> clé de commande désactivable
const KEY_OF = {
  rename: 'rename', visible: 'set', invisible: 'set', set: 'set', open: 'open/private', private: 'open/private',
  add: 'add/del', del: 'add/del', kick: 'kick', mute: 'mute', unmute: 'unmute', deaf: 'deaf', undeaf: 'undeaf',
  kickall: 'kickall', muteall: 'muteall', unmuteall: 'unmuteall', deafall: 'deafall', undeafall: 'undeafall',
  invite: 'invite', limit: 'limit', close: 'close', transfer: 'transfer',
};

function state(guildId) {
  const s = store.get(guildId, KEY, {});
  s.categoryId = s.categoryId || null;
  s.sourceId = s.sourceId || null;
  s.backupCategoryId = s.backupCategoryId || null;
  s.name = s.name || '(user.name)';
  s.limit = Number.isInteger(s.limit) ? s.limit : 0;
  for (const k of ['anywhere', 'panel', 'creatorMove', 'hidden']) s[k] = !!s[k];
  for (const k of ['required', 'forbidden', 'disabled']) s[k] = Array.isArray(s[k]) ? s[k] : [];
  s.channels = s.channels && typeof s.channels === 'object' ? s.channels : {};
  return s;
}
const save = () => store.save();
const isOwnerLike = (guild, userId) => userId === guild.ownerId;

const fmtName = (template, member) => {
  const name = String(template || '(user.name)')
    .replace(/\(user\.name\)/gi, member.displayName)
    .replace(/\(user\.tag\)/gi, member.user.username)
    .replace(/\(user\.id\)/gi, member.id)
    .trim();
  return (name || `salon de ${member.displayName}`).slice(0, 100);
};

// ---------- Création et suppression des salons ----------
async function pickParent(guild, st, src) {
  const main = (st.categoryId && guild.channels.cache.get(st.categoryId)) || src.parent || null;
  if (!main || main.children.cache.size < MAX_CHILDREN) return main;
  let backup = st.backupCategoryId && guild.channels.cache.get(st.backupCategoryId);
  if (!backup || backup.children.cache.size >= MAX_CHILDREN) {
    backup = await guild.channels.create({ name: `${main.name} 2`.slice(0, 100), type: ChannelType.GuildCategory, reason: 'Vocaux temporaires : catégorie de secours' }).catch(() => null);
    if (backup) { st.backupCategoryId = backup.id; save(); }
  }
  return backup || main;
}

async function createFor(member) {
  const guild = member.guild;
  const st = state(guild.id);
  const src = guild.channels.cache.get(st.sourceId);
  if (!src) return;

  if (st.required.length && !st.required.some((id) => member.roles.cache.has(id))) {
    return member.voice.disconnect('Vocal temporaire : rôle requis manquant').catch(() => {});
  }
  if (st.forbidden.some((id) => member.roles.cache.has(id))) {
    return member.voice.disconnect('Vocal temporaire : rôle interdit').catch(() => {});
  }
  const owned = Object.entries(st.channels).find(([id, v]) => v.ownerId === member.id && guild.channels.cache.has(id));
  if (owned) return member.voice.setChannel(owned[0], 'Vocal temporaire : salon existant').catch(() => {});

  const me = guild.members.me;
  const parent = await pickParent(guild, st, src);
  const base = {
    name: fmtName(st.name, member), type: ChannelType.GuildVoice, parent: parent?.id, userLimit: st.limit || 0,
    reason: `Vocal temporaire de ${member.user.tag}`,
  };
  const inherited = [...(parent?.permissionOverwrites?.cache.values() || [])]
    .filter((o) => o.id !== member.id && !(st.hidden && o.id === guild.id))
    .map((o) => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny }));
  if (st.hidden) inherited.push({ id: guild.id, deny: [P.ViewChannel] });
  const ownerPerms = [P.ViewChannel, P.Connect, P.Speak, ...(st.creatorMove ? [P.MoveMembers] : [])];
  // Le bot ne peut donner que des permissions qu'il possède lui-même dans la catégorie
  const mine = parent ? me.permissionsIn(parent) : me.permissions;
  const grantable = ownerPerms.filter((p) => mine.has(p));

  // Tentatives de plus en plus simples : la première qui passe est utilisée
  const attempts = [
    [...inherited, { id: member.id, allow: grantable }],
    [...(st.hidden ? [{ id: guild.id, deny: [P.ViewChannel] }] : []), { id: member.id, allow: grantable }],
    [],
  ];
  let channel = null;
  for (const permissionOverwrites of attempts) {
    channel = await guild.channels.create({ ...base, permissionOverwrites }).catch((e) => { console.error('[tempvoice] création :', e.message); return null; });
    if (channel) break;
  }
  if (!channel) return;

  const fresh = state(guild.id);
  fresh.channels[channel.id] = { ownerId: member.id };
  save();
  const moved = await member.voice.setChannel(channel, 'Vocal temporaire').then(() => true).catch((e) => { console.error('[tempvoice] déplacement :', e.message, '(le bot a-t-il « Déplacer des membres » ?)'); return false; });
  if (!moved) return destroy(guild, channel.id);
  if (fresh.panel) await channel.send(renderPanel(channel, member)).catch((e) => console.error('[tempvoice] panel :', e.message));
}

async function destroy(guild, channelId) {
  const st = state(guild.id);
  delete st.channels[channelId];
  save();
  const ch = guild.channels.cache.get(channelId);
  if (ch) await ch.delete('Vocal temporaire vide').catch(() => {});
}

async function onVoiceState(oldState, newState) {
  const member = newState.member || oldState.member;
  const guild = newState.guild || oldState.guild;
  const peek = store.peek(guild.id, KEY);
  if (!peek) return;
  const st = state(guild.id);

  // Le salon temporaire est supprimé dès que plus personne n'est dedans
  const left = oldState.channelId;
  if (left && st.channels[left] && left !== newState.channelId) {
    const ch = guild.channels.cache.get(left);
    if (!ch) { delete st.channels[left]; save(); }
    else if (ch.members.size === 0) await destroy(guild, left);
  }
  if (member && !member.user.bot && st.sourceId && newState.channelId === st.sourceId && oldState.channelId !== st.sourceId) {
    await createFor(member);
  }
}

// Au démarrage : supprime les salons temporaires vides ou disparus
async function sweep(client) {
  for (const guild of client.guilds.cache.values()) {
    const st = store.peek(guild.id, KEY);
    if (!st?.channels) continue;
    for (const id of Object.keys(st.channels)) {
      const ch = guild.channels.cache.get(id);
      if (!ch) delete st.channels[id];
      else if (ch.members.size === 0) await ch.delete('Vocal temporaire vide').catch(() => {});
      if (ch && ch.members.size === 0) delete st.channels[id];
    }
  }
  save();
}

// ---------- Actions (panel et commandes +pv) ----------
const targetsOf = (guild, text) => permissions.parseTargets(guild, text);
function memberInChannel(guild, channel, text) {
  const t = targetsOf(guild, text).find((x) => x.type === 'user');
  if (!t) throw new Error('Mentionne un membre (ou donne un ID).');
  const m = channel.members.get(t.id);
  if (!m) throw new Error("Ce membre n'est pas dans ton salon vocal.");
  return m;
}

async function perform(guild, channel, owner, action, arg = '') {
  const key = KEY_OF[action];
  const st = state(guild.id);
  if (key && st.disabled.includes(key)) throw new Error('Cette commande est désactivée sur ce serveur.');
  const others = () => [...channel.members.values()].filter((m) => m.id !== owner.id && !m.user.bot);
  const forEach = async (fn) => { let n = 0; for (const m of others()) await fn(m).then(() => n++).catch(() => {}); return n; };

  switch (action) {
    case 'rename': {
      const name = String(arg).trim().slice(0, 100);
      if (!name) throw new Error('Donne un nom pour le salon.');
      await channel.setName(name, 'Vocal temporaire : renommage');
      return `Le salon a été renommé en **${name}**`;
    }
    case 'visible': case 'invisible': case 'set': {
      const hide = action === 'invisible' || String(arg).trim().toLowerCase() === 'invisible';
      await channel.permissionOverwrites.edit(guild.id, { ViewChannel: hide ? false : null });
      return hide ? 'Le salon est maintenant **invisible**' : 'Le salon est maintenant **visible**';
    }
    case 'open': case 'private': {
      const lock = action === 'private';
      await channel.permissionOverwrites.edit(guild.id, { Connect: lock ? false : null });
      return lock ? 'Le salon est maintenant **verrouillé**' : 'Le salon est maintenant **ouvert**';
    }
    case 'add': case 'del': {
      const targets = targetsOf(guild, arg);
      if (!targets.length) throw new Error('Mentionne un membre ou un rôle (ou donne un ID).');
      for (const t of targets) {
        if (action === 'add') await channel.permissionOverwrites.edit(t.id, { ViewChannel: true, Connect: true });
        else if (t.id !== owner.id) await channel.permissionOverwrites.delete(t.id);
      }
      return `${targets.map(permissions.mention).join(', ')} ${action === 'add' ? 'peut maintenant rejoindre le salon' : 'n\'a plus d\'accès spécifique au salon'}`;
    }
    case 'kick': {
      const m = memberInChannel(guild, channel, arg);
      if (m.id === owner.id) throw new Error('Tu ne peux pas t\'expulser toi-même.');
      await channel.permissionOverwrites.edit(m.id, { Connect: false });
      await m.voice.disconnect('Vocal temporaire : expulsé');
      return `${m} a été expulsé du salon`;
    }
    case 'mute': case 'unmute': case 'deaf': case 'undeaf': {
      const m = memberInChannel(guild, channel, arg);
      if (action === 'mute' || action === 'unmute') await m.voice.setMute(action === 'mute');
      else await m.voice.setDeaf(action === 'deaf');
      return `${m} : ${{ mute: 'mute', unmute: 'unmute', deaf: 'mis en sourdine casque', undeaf: 'sourdine casque retirée' }[action]}`;
    }
    case 'kickall': return `**${await forEach((m) => m.voice.disconnect('Vocal temporaire : kickall'))}** membre(s) expulsé(s)`;
    case 'muteall': return `**${await forEach((m) => m.voice.setMute(true))}** membre(s) mute`;
    case 'unmuteall': return `**${await forEach((m) => m.voice.setMute(false))}** membre(s) unmute`;
    case 'deafall': return `**${await forEach((m) => m.voice.setDeaf(true))}** membre(s) en sourdine casque`;
    case 'undeafall': return `**${await forEach((m) => m.voice.setDeaf(false))}** membre(s) sans sourdine casque`;
    case 'invite': {
      const t = targetsOf(guild, arg).find((x) => x.type === 'user');
      if (!t) throw new Error('Mentionne un membre (ou donne un ID).');
      await channel.permissionOverwrites.edit(t.id, { ViewChannel: true, Connect: true });
      const target = await guild.members.fetch(t.id).catch(() => null);
      if (target) await target.send(`${owner.displayName} t'invite dans son salon vocal **${channel.name}** sur **${guild.name}** : ${channel.url}`).catch(() => {});
      return `<@${t.id}> a été invité dans le salon`;
    }
    case 'limit': {
      const n = Number(String(arg).trim());
      if (!Number.isInteger(n) || n < 0 || n > 99) throw new Error('Donne un nombre entre 0 (illimité) et 99.');
      await channel.setUserLimit(n);
      return n ? `La limite est maintenant de **${n}** membres` : 'Le salon n\'a plus de limite';
    }
    case 'transfer': {
      const t = targetsOf(guild, arg).find((x) => x.type === 'user');
      if (!t) throw new Error('Mentionne un membre (ou donne un ID).');
      const target = await guild.members.fetch(t.id).catch(() => null);
      if (!target || target.user.bot) throw new Error('Ce membre est introuvable.');
      if (target.id === owner.id) throw new Error('Tu es déjà le propriétaire.');
      await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, Connect: true, Speak: true, ...(st.creatorMove ? { MoveMembers: true } : {}) });
      if (st.creatorMove) await channel.permissionOverwrites.delete(owner.id).catch(() => {});
      st.channels[channel.id].ownerId = target.id;
      save();
      return `${target} est maintenant le propriétaire du salon`;
    }
    case 'close': {
      await destroy(guild, channel.id);
      return 'Le salon a été supprimé';
    }
    default: throw new Error('Action inconnue.');
  }
}

// Trouve le salon temporaire d'un membre pour les commandes +pv
function ownedChannel(guild, member) {
  const st = state(guild.id);
  const entry = Object.entries(st.channels).find(([id, v]) => v.ownerId === member.id && guild.channels.cache.has(id));
  if (!entry) return null;
  const channel = guild.channels.cache.get(entry[0]);
  if (!st.anywhere && member.voice.channelId !== channel.id) return null;
  return channel;
}

// ---------- Panel de contrôle (dans le salon créé) ----------
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row = (...b) => new ActionRowBuilder().addComponents(...b);

function renderPanel(channel, owner) {
  const id = (a) => `tv_p_${a}:${channel.id}`;
  const c = new ContainerBuilder().setAccentColor(GRAY)
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('## Panel de Contrôle Vocal Temporaire'))
      .setButtonAccessory(new ButtonBuilder().setCustomId(id('close')).setLabel('Fermer').setStyle(ButtonStyle.Secondary)))
    .addTextDisplayComponents(td('*Cliquez sur les boutons pour contrôler votre salon vocal temporaire.*'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Visibilité & Verrouillage**'))
    .addActionRowComponents(row(btn(id('private'), 'Verrouiller'), btn(id('open'), 'Déverrouiller'), btn(id('invisible'), 'Masquer'), btn(id('visible'), 'Afficher'), btn(id('rename'), 'Renommer')))
    .addTextDisplayComponents(td('**Membres & Permissions**'))
    .addActionRowComponents(row(btn(id('add'), 'Ajouter'), btn(id('del'), 'Retirer'), btn(id('limit'), 'Limite'), btn(id('kick'), 'Expulser')))
    .addTextDisplayComponents(td('**Modération Individuelle**'))
    .addActionRowComponents(row(btn(id('mute'), 'Mute'), btn(id('unmute'), 'Unmute'), btn(id('deaf'), 'Deaf'), btn(id('undeaf'), 'Undeaf')))
    .addTextDisplayComponents(td('**Modération Globale**'))
    .addActionRowComponents(row(btn(id('kickall'), 'Kickall'), btn(id('muteall'), 'Muteall'), btn(id('unmuteall'), 'Unmuteall'), btn(id('deafall'), 'Deafall'), btn(id('undeafall'), 'Undeafall')))
    .addTextDisplayComponents(td('**Gestion & Propriété**'))
    .addActionRowComponents(row(btn(id('transfer'), 'Transférer la propriété'), btn(id('invite'), 'Inviter un membre')))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`-# Salon temporaire de <@${owner.id}> · © Glow Bots`));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

const NEEDS_USER = new Set(['kick', 'mute', 'unmute', 'deaf', 'undeaf', 'transfer', 'invite']);
const NEEDS_MENTIONABLE = new Set(['add', 'del']);
const DIRECT = new Set(['private', 'open', 'invisible', 'visible', 'kickall', 'muteall', 'unmuteall', 'deafall', 'undeafall', 'close']);
const PROMPT = {
  kick: 'Sélectionnez un membre à expulser', mute: 'Sélectionnez un membre à mute', unmute: 'Sélectionnez un membre à unmute',
  deaf: 'Sélectionnez un membre à mettre en sourdine casque', undeaf: 'Sélectionnez un membre à qui retirer la sourdine casque',
  transfer: 'Sélectionnez le nouveau propriétaire', invite: 'Sélectionnez un membre à inviter',
  add: 'Sélectionnez un membre ou un rôle à autoriser', del: 'Sélectionnez un membre ou un rôle à retirer',
};

async function onPanelInteraction(interaction, kind, action, channelId) {
  const guild = interaction.guild;
  const st = state(guild.id);
  const channel = guild.channels.cache.get(channelId);
  const info = st.channels[channelId];
  if (!channel || !info) return interaction.reply(box("Ce salon temporaire n'existe plus."));
  if (info.ownerId !== interaction.user.id && !isOwnerLike(guild, interaction.user.id)) {
    return interaction.reply(box('Seul le propriétaire du salon peut utiliser ce panel.'));
  }
  const owner = guild.members.cache.get(info.ownerId) || await guild.members.fetch(info.ownerId).catch(() => null) || interaction.member;
  const disabled = st.disabled.includes(KEY_OF[action]);
  if (disabled && kind === 'p') return interaction.reply(box('Cette commande est désactivée sur ce serveur.'));

  if (kind === 'p') {
    if (action === 'rename') return interaction.showModal(modal(`tv_m_rename:${channelId}`, 'Renommer le salon', [['Nouveau nom', short('v', true, { max: 100, value: channel.name })]]));
    if (action === 'limit') return interaction.showModal(modal(`tv_m_limit:${channelId}`, 'Limite d\'utilisateurs', [['Nombre (0 = illimité)', short('v', true, { max: 2, value: channel.userLimit || 0 })]]));
    if (NEEDS_USER.has(action) || NEEDS_MENTIONABLE.has(action)) {
      const menu = NEEDS_USER.has(action)
        ? new UserSelectMenuBuilder().setCustomId(`tv_u_${action}:${channelId}`).setPlaceholder(PROMPT[action]).setMinValues(1).setMaxValues(1)
        : new MentionableSelectMenuBuilder().setCustomId(`tv_u_${action}:${channelId}`).setPlaceholder(PROMPT[action]).setMinValues(1).setMaxValues(5);
      const c = new ContainerBuilder().setAccentColor(GRAY)
        .addTextDisplayComponents(td(PROMPT[action]))
        .addActionRowComponents(row(menu));
      return interaction.reply({ components: [c], flags: V2 | EPH, allowedMentions: NO_MENTIONS });
    }
  }
  try {
    const arg = kind === 'u' ? [...interaction.values].map((v) => `<@${v}>`).join(' ') : '';
    let mentionArg = arg;
    if (kind === 'u' && NEEDS_MENTIONABLE.has(action)) {
      mentionArg = [...interaction.values].map((v) => (interaction.roles?.has(v) ? `<@&${v}>` : `<@${v}>`)).join(' ');
    }
    const text = await perform(guild, channel, owner, action, mentionArg);
    if (kind === 'u') return interaction.update(boxEdit(text, 'Vocal temporaire'));
    return interaction.reply(box(text, 'Vocal temporaire'));
  } catch (e) {
    return kind === 'u' ? interaction.update(box(e.message)) : interaction.reply(box(e.message));
  }
}

async function onPanelModal(interaction, action, channelId) {
  const guild = interaction.guild;
  const st = state(guild.id);
  const channel = guild.channels.cache.get(channelId);
  const info = st.channels[channelId];
  if (!channel || !info) return interaction.reply(box("Ce salon temporaire n'existe plus."));
  if (info.ownerId !== interaction.user.id && !isOwnerLike(guild, interaction.user.id)) {
    return interaction.reply(box('Seul le propriétaire du salon peut utiliser ce panel.'));
  }
  const owner = guild.members.cache.get(info.ownerId) || interaction.member;
  try {
    const text = await perform(guild, channel, owner, action, interaction.fields.getTextInputValue('v'));
    return interaction.reply(box(text, 'Vocal temporaire'));
  } catch (e) {
    return interaction.reply(box(e.message));
  }
}

// ---------- Panneau de configuration (+tempvoice) ----------
const mark = (v) => (v ? 'Activé' : 'Désactivé');
const channelText = (guild, id, fallback) => (id && guild.channels.cache.get(id) ? `<#${id}>` : fallback);

function renderSettings(guild, userId, page = 'main') {
  const st = state(guild.id);
  const id = (a, extra = '') => `tv_s_${a}:${userId}${extra ? `:${extra}` : ''}`;
  const c = new ContainerBuilder().setAccentColor(GRAY);
  const back = () => row(btn(id('main'), 'Retour'));

  if (page === 'backup') {
    c.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('## Paramètres des vocaux temporaires'), td('**Catégorie de secours**\nCréation auto si la catégorie principale est pleine'))
      .setButtonAccessory(new ButtonBuilder().setCustomId(id('main')).setLabel('Retour').setStyle(ButtonStyle.Secondary)));
    c.addActionRowComponents(row(btn(id('newcat'), 'Créer une catégorie')));
    const m = new ChannelSelectMenuBuilder().setCustomId(id('bcat')).setPlaceholder('Fais un choix').setChannelTypes(ChannelType.GuildCategory).setMinValues(0).setMaxValues(1);
    if (st.backupCategoryId && guild.channels.cache.has(st.backupCategoryId)) m.setDefaultChannels(st.backupCategoryId);
    c.addActionRowComponents(row(m));
  } else if (page === 'roles') {
    c.addTextDisplayComponents(td('## Gestion des rôles vocaux temporaires'), td('Définissez les rôles requis et interdits pour rejoindre un vocal temporaire'));
    const mk = (cid, ph, ids) => {
      const m = new RoleSelectMenuBuilder().setCustomId(cid).setPlaceholder(ph).setMinValues(0).setMaxValues(25);
      const valid = ids.filter((r) => guild.roles.cache.has(r));
      if (valid.length) m.setDefaultRoles(valid);
      return row(m);
    };
    c.addTextDisplayComponents(td('**Rôles requis**')).addActionRowComponents(mk(id('req'), 'Fais un choix', st.required));
    c.addTextDisplayComponents(td('**Rôles interdits**')).addActionRowComponents(mk(id('forb'), 'Fais un choix', st.forbidden));
    c.addActionRowComponents(row(btn(id('main'), 'Retour'), btn(id('clearroles'), 'Tout supprimer')));
  } else if (page === 'cmds') {
    c.addTextDisplayComponents(td('## Commandes des vocaux temporaires'), td('Choisis une commande pour l\'activer ou la désactiver.'));
    c.addSeparatorComponents(sep());
    c.addTextDisplayComponents(td(PV_COMMANDS.map(([k, usage]) => `\`${usage}\` ${mark(!st.disabled.includes(k))}`).join('\n')));
    const select = new StringSelectMenuBuilder().setCustomId(id('cmdsel')).setPlaceholder('Fais un choix').addOptions(
      PV_COMMANDS.map(([k]) => ({ label: `pv ${k} · ${mark(!st.disabled.includes(k))}`, value: k })),
    );
    c.addActionRowComponents(row(select));
    c.addActionRowComponents(back());
  } else {
    c.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('## Paramètres des vocaux temporaires'))
      .setButtonAccessory(new ButtonBuilder().setCustomId(id('backup')).setLabel('Catégorie de secours').setStyle(ButtonStyle.Secondary)));
    c.addTextDisplayComponents(td('**Catégorie**'));
    c.addActionRowComponents(row(btn(id('auto'), 'Auto-Configuration')));
    const cat = new ChannelSelectMenuBuilder().setCustomId(id('cat')).setPlaceholder('Salons vocaux').setChannelTypes(ChannelType.GuildCategory).setMinValues(0).setMaxValues(1);
    if (st.categoryId && guild.channels.cache.has(st.categoryId)) cat.setDefaultChannels(st.categoryId);
    c.addActionRowComponents(row(cat));
    c.addTextDisplayComponents(td('**Salon source**'));
    const src = new ChannelSelectMenuBuilder().setCustomId(id('src')).setPlaceholder('Fais un choix').setChannelTypes(...VOICE_TYPES).setMinValues(0).setMaxValues(1);
    if (st.sourceId && guild.channels.cache.has(st.sourceId)) src.setDefaultChannels(st.sourceId);
    c.addActionRowComponents(row(src));
    const pencil = (a) => new ButtonBuilder().setCustomId(id(a)).setLabel('Modifier').setStyle(ButtonStyle.Secondary);
    c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(`**Nom des salons créés**\n${st.name}`)).setButtonAccessory(pencil('name')));
    c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(`**Limite d'utilisateurs**\n${st.limit || '∞'}`)).setButtonAccessory(pencil('limit')));
    c.addSeparatorComponents(sep());
    const toggle = (key, label) => c.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td(`**${label}**`))
      .setButtonAccessory(new ButtonBuilder().setCustomId(id('tgl', key)).setLabel(mark(st[key])).setStyle(ButtonStyle.Secondary)));
    toggle('anywhere', "Commandes dans n'importe quel salon");
    toggle('panel', 'Panel interactif dans les salons créés');
    toggle('creatorMove', 'Le créateur peut déplacer les membres');
    toggle('hidden', 'Le salon est invisible par défaut');
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(row(btn(id('roles'), 'Modules de rôles'), btn(id('reset'), 'Réinitialiser les salons'), btn(id('cmds'), 'Commandes')));
  }
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(td('-# © Glow Bots'));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

async function autoConfig(guild) {
  const st = state(guild.id);
  const category = await guild.channels.create({ name: 'Vocaux temporaires', type: ChannelType.GuildCategory, reason: 'Vocaux temporaires : auto-configuration' });
  const source = await guild.channels.create({ name: 'Créer ton salon', type: ChannelType.GuildVoice, parent: category.id, reason: 'Vocaux temporaires : auto-configuration' });
  st.categoryId = category.id;
  st.sourceId = source.id;
  save();
}

async function resetChannels(guild) {
  const st = state(guild.id);
  let n = 0;
  for (const id of Object.keys(st.channels)) {
    const ch = guild.channels.cache.get(id);
    if (ch) await ch.delete('Vocaux temporaires : réinitialisation').then(() => n++).catch(() => {});
  }
  st.channels = {};
  save();
  return n;
}

async function onSettingsInteraction(interaction, action, userId, extra) {
  if (interaction.user.id !== userId) return interaction.reply(box("Ce menu ne t'appartient pas.", 'Accès refusé'));
  const guild = interaction.guild;
  const st = state(guild.id);
  const refresh = (page) => interaction.update(renderSettings(guild, userId, page));

  if (interaction.isModalSubmit()) {
    const v = interaction.fields.getTextInputValue('v').trim();
    if (action === 'name') st.name = v.slice(0, 90) || '(user.name)';
    if (action === 'limit') {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 99) return interaction.reply(box('Donne un nombre entre 0 (illimité) et 99.'));
      st.limit = n;
    }
    save();
    return interaction.update(renderSettings(guild, userId, 'main'));
  }
  if (interaction.isButton()) {
    switch (action) {
      case 'main': return refresh('main');
      case 'backup': return refresh('backup');
      case 'roles': return refresh('roles');
      case 'cmds': return refresh('cmds');
      case 'name': return interaction.showModal(modal(`tv_m_name:${userId}`, 'Nom des salons créés', [['Nom ((user.name), (user.tag), (user.id))', short('v', true, { max: 90, value: st.name })]]));
      case 'limit': return interaction.showModal(modal(`tv_m_slimit:${userId}`, "Limite d'utilisateurs", [['Nombre (0 = illimité)', short('v', true, { max: 2, value: st.limit })]]));
      case 'tgl':
        if (!['anywhere', 'panel', 'creatorMove', 'hidden'].includes(extra)) return;
        st[extra] = !st[extra];
        save();
        return refresh('main');
      case 'auto':
        await interaction.deferUpdate();
        try { await autoConfig(guild); } catch (e) { return interaction.followUp(box(`Auto-configuration impossible : ${e.message}`)); }
        return interaction.editReply(renderSettings(guild, userId, 'main'));
      case 'newcat': {
        await interaction.deferUpdate();
        const cat = await guild.channels.create({ name: 'Vocaux temporaires 2', type: ChannelType.GuildCategory, reason: 'Vocaux temporaires : catégorie de secours' }).catch(() => null);
        if (cat) { st.backupCategoryId = cat.id; save(); }
        return interaction.editReply(renderSettings(guild, userId, 'backup'));
      }
      case 'reset': {
        await interaction.deferReply({ flags: EPH });
        const n = await resetChannels(guild);
        return interaction.editReply(payload({ title: 'Vocaux temporaires', body: `**${n}** salon(s) temporaire(s) supprimé(s)`, footer: '© Glow Bots' }));
      }
      case 'clearroles':
        st.required = []; st.forbidden = [];
        save();
        return refresh('roles');
      default: return;
    }
  }
  if (interaction.isChannelSelectMenu()) {
    const ch = interaction.channels.first() || null;
    if (action === 'cat') st.categoryId = ch?.id || null;
    else if (action === 'src') st.sourceId = ch?.id || null;
    else if (action === 'bcat') { st.backupCategoryId = ch?.id || null; save(); return refresh('backup'); }
    else return;
    save();
    return refresh('main');
  }
  if (interaction.isRoleSelectMenu()) {
    const ids = [...interaction.values];
    if (action === 'req') st.required = ids;
    else if (action === 'forb') st.forbidden = ids;
    else return;
    save();
    return refresh('roles');
  }
  if (interaction.isStringSelectMenu() && action === 'cmdsel') {
    const key = interaction.values[0];
    st.disabled = st.disabled.includes(key) ? st.disabled.filter((k) => k !== key) : [...st.disabled, key];
    save();
    return refresh('cmds');
  }
}

async function onInteraction(interaction) {
  const [head, arg1, arg2] = interaction.customId.split(':');
  const m = head.match(/^tv_(s|p|u|m)_(.+)$/);
  if (!m) return;
  const [, kind, action] = m;
  if (kind === 's') return onSettingsInteraction(interaction, action, arg1, arg2);
  if (kind === 'm') {
    if (action === 'name' || action === 'slimit') return onSettingsInteraction(interaction, action === 'slimit' ? 'limit' : action, arg1);
    return onPanelModal(interaction, action === 'limit' ? 'limit' : action, arg1);
  }
  return onPanelInteraction(interaction, kind, action, arg1);
}

module.exports = {
  PV_COMMANDS, state, save, onVoiceState, sweep, perform, ownedChannel, renderSettings, renderPanel, onInteraction,
};
