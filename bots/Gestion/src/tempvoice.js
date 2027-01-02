const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, StringSelectMenuBuilder, ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder, UserSelectMenuBuilder, MentionableSelectMenuBuilder, ChannelType, PermissionFlagsBits: P, MessageFlags,
} = require('discord.js');
const store = require('./store');
const { clean } = require('./kit');
const botconfig = require('./botconfig');
const owners = require('./owners');
const buyers = require('./buyers');
const permissions = require('./permissions');
const { td, sep, V2, ContainerBuilder, modal, short } = require('./ui');

const KEY = 'tempvoice';
const NO_MENTIONS = { parse: [] };
const EPH = MessageFlags.Ephemeral;
// Réponses éphémères en container (Components V2), sans couleur : un message V2 n'a pas de `content`.
const ctr = (t) => new ContainerBuilder().addTextDisplayComponents(td(t));
const ephBox = (t) => ({ components: [ctr(t)], flags: V2 | EPH, allowedMentions: NO_MENTIONS });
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
const isOwnerLike = (guild, userId) => userId === guild.ownerId || owners.isOwner(userId) || buyers.isBuyer(userId);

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
  if (fresh.panel) await channel.send(renderPanel(channel, member)).catch((e) => console.error('[tempvoice] panneau :', e.message));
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

// ---------- Actions (panneau et commandes +pv) ----------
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
      if (target) await target.send(require('./kit').note(`${owner.displayName} t'invite dans son salon vocal **${channel.name}** sur **${guild.name}** : ${channel.url}`)).catch(() => {});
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

// ---------- Panneau de contrôle (dans le salon créé) ----------
const btn = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
const row = (...b) => new ActionRowBuilder().addComponents(...b);

const ACTIONS = [
  ['private', 'Verrouiller', 'Plus personne ne peut entrer'], ['open', 'Déverrouiller', 'Tout le monde peut entrer'],
  ['invisible', 'Masquer', 'Le salon ne se voit plus'], ['visible', 'Afficher', 'Le salon se voit à nouveau'],
  ['rename', 'Renommer', 'Changer le nom du salon'], ['limit', 'Limite de places', 'De 0 (sans limite) à 99'],
  ['add', 'Autoriser', 'Un membre ou un rôle peut entrer'], ['del', 'Retirer un accès', 'Enlever un membre ou un rôle'],
  ['invite', 'Inviter', 'Envoyer une invitation en message privé'], ['kick', 'Expulser', 'Sortir un membre du salon'],
  ['mute', 'Couper un micro', 'Pour un membre'], ['unmute', 'Rendre un micro', 'Pour un membre'],
  ['deaf', 'Couper un casque', 'Pour un membre'], ['undeaf', 'Rendre un casque', 'Pour un membre'],
  ['muteall', 'Couper tous les micros'], ['unmuteall', 'Rendre tous les micros'],
  ['deafall', 'Couper tous les casques'], ['undeafall', 'Rendre tous les casques'],
  ['kickall', 'Expulser tout le monde'], ['transfer', 'Donner le salon', 'Changer de propriétaire'],
  ['close', 'Supprimer le salon'],
];
// Ce que l'action change : le cache de Discord n'est pas encore à jour quand la fiche est refaite.
const APRES = { private: { locked: true }, open: { locked: false }, invisible: { hidden: true }, visible: { hidden: false } };

function renderPanel(channel, owner, apres = {}) {
  const guild = channel.guild, deny = channel.permissionOverwrites?.cache.get(guild?.id)?.deny;
  const { locked = !!deny?.has(P.Connect), hidden = !!deny?.has(P.ViewChannel) } = apres;
  const off = guild ? state(guild.id).disabled : [];
  const options = ACTIONS.filter(([a]) => !off.includes(KEY_OF[a]));
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## Salon vocal'))
    .addTextDisplayComponents(td(`**Propriétaire :** <@${owner.id}>\n**État :** ${locked ? 'verrouillé' : 'ouvert'}, ${hidden ? 'invisible' : 'visible'}, ${channel.userLimit ? `${channel.userLimit} places` : 'sans limite'}`));
  if (options.length) {
    c.addSeparatorComponents(sep()).addActionRowComponents(row(new StringSelectMenuBuilder().setCustomId(`tv_p_menu:${channel.id}`).setPlaceholder('Que veux-tu faire ?')
      .addOptions(options.map(([value, label, description]) => ({ value, label, ...(description ? { description } : {}) })))));
  }
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

const NEEDS_USER = new Set(['kick', 'mute', 'unmute', 'deaf', 'undeaf', 'transfer', 'invite']);
const NEEDS_MENTIONABLE = new Set(['add', 'del']);
const DIRECT = new Set(['private', 'open', 'invisible', 'visible', 'kickall', 'muteall', 'unmuteall', 'deafall', 'undeafall', 'close']);
const PROMPT = {
  kick: 'Choisis le membre à expulser', mute: 'Choisis le micro à couper', unmute: 'Choisis le micro à rendre',
  deaf: 'Choisis le casque à couper', undeaf: 'Choisis le casque à rendre',
  transfer: 'Choisis le nouveau propriétaire', invite: 'Choisis qui inviter',
  add: 'Choisis qui autoriser', del: 'Choisis qui retirer',
};

async function onPanelInteraction(interaction, kind, action, channelId) {
  const guild = interaction.guild;
  const fromMenu = kind === 'p' && action === 'menu';
  if (fromMenu) action = interaction.values[0];
  const st = state(guild.id);
  const channel = guild.channels.cache.get(channelId);
  const info = st.channels[channelId];
  if (!channel || !info) return interaction.reply(ephBox("Ce salon temporaire n'existe plus."));
  if (info.ownerId !== interaction.user.id && !isOwnerLike(guild, interaction.user.id)) {
    return interaction.reply(ephBox('Seul le propriétaire du salon peut utiliser ce panneau.'));
  }
  const owner = guild.members.cache.get(info.ownerId) || await guild.members.fetch(info.ownerId).catch(() => null) || interaction.member;
  const panneau = (apres) => renderPanel(channel, guild.members.cache.get(st.channels[channelId]?.ownerId) || owner, apres);
  // Depuis le menu, la fiche est refaite : sinon le choix resterait coché et ne pourrait pas être repris.
  const answer = async (p, apres) => {
    if (!fromMenu) return interaction.deferred ? interaction.editReply(p) : interaction.reply(p);
    if (interaction.deferred) await interaction.editReply(panneau(apres));
    else await interaction.update(panneau(apres));
    return interaction.followUp(p);
  };
  if (kind === 'p' && st.disabled.includes(KEY_OF[action])) return answer(ephBox('Cette commande est désactivée sur ce serveur.'));

  if (kind === 'p') {
    const ask = action === 'rename' ? modal(`tv_m_rename:${channelId}`, 'Renommer le salon', [['Nouveau nom', short('v', true, { max: 100, value: channel.name })]])
      : action === 'limit' ? modal(`tv_m_limit:${channelId}`, 'Limite de places', [['Nombre (0 = illimité)', short('v', true, { max: 2, value: channel.userLimit || 0 })]]) : null;
    if (ask) {
      await interaction.showModal(ask);
      // Formulaire fermé sans valider : le menu doit pouvoir resservir.
      if (fromMenu) await interaction.message?.edit(panneau()).catch(() => {});
      return;
    }
    if (NEEDS_USER.has(action) || NEEDS_MENTIONABLE.has(action)) {
      const menu = NEEDS_USER.has(action)
        ? new UserSelectMenuBuilder().setCustomId(`tv_u_${action}:${channelId}`).setPlaceholder(PROMPT[action]).setMinValues(1).setMaxValues(1)
        : new MentionableSelectMenuBuilder().setCustomId(`tv_u_${action}:${channelId}`).setPlaceholder(PROMPT[action]).setMinValues(1).setMaxValues(5);
      return answer({ components: [row(menu)], flags: V2 | EPH });
    }
  }
  try {
    const arg = kind === 'u' ? [...interaction.values].map((v) => `<@${v}>`).join(' ') : '';
    let mentionArg = arg;
    if (kind === 'u' && NEEDS_MENTIONABLE.has(action)) {
      mentionArg = [...interaction.values].map((v) => (interaction.roles?.has(v) ? `<@&${v}>` : `<@${v}>`)).join(' ');
    }
    // Couper dix micros prend plus de 3 secondes : on accuse réception avant d’agir.
    if (kind === 'u' || fromMenu) await interaction.deferUpdate();
    else await interaction.deferReply({ flags: EPH });
    const text = await perform(guild, channel, owner, action, mentionArg);
    if (kind === 'u') return interaction.editReply({ components: [ctr(text)], allowedMentions: NO_MENTIONS });
    // Le salon supprimé emporte sa fiche : rien à refaire.
    return action === 'close' && fromMenu ? interaction.followUp(ephBox(text)) : answer(ephBox(text), APRES[action]);
  } catch (e) {
    const why = globalThis.__glowWhy?.(e) || e.message;
    return kind === 'u' ? interaction.editReply({ components: [ctr(why)], allowedMentions: NO_MENTIONS }) : answer(ephBox(why));
  }
}

async function onPanelModal(interaction, action, channelId) {
  const guild = interaction.guild;
  const st = state(guild.id);
  const channel = guild.channels.cache.get(channelId);
  const info = st.channels[channelId];
  if (!channel || !info) return interaction.reply(ephBox("Ce salon temporaire n'existe plus."));
  if (info.ownerId !== interaction.user.id && !isOwnerLike(guild, interaction.user.id)) {
    return interaction.reply(ephBox('Seul le propriétaire du salon peut utiliser ce panneau.'));
  }
  const owner = guild.members.cache.get(info.ownerId) || interaction.member;
  // Discord fait patienter un troisième renommage en dix minutes : on accuse réception avant.
  const fiche = interaction.isFromMessage?.();
  if (fiche) await interaction.deferUpdate();
  else await interaction.deferReply({ flags: EPH });
  let text;
  try {
    text = await perform(guild, channel, owner, action, interaction.fields.getTextInputValue('v'));
  } catch (e) {
    text = globalThis.__glowWhy?.(e) || e.message;
  }
  if (!fiche) return interaction.editReply(ephBox(text));
  await interaction.editReply(renderPanel(channel, owner));
  return interaction.followUp(ephBox(text));
}

// ---------- Panneau de configuration (+tempvoice) ----------
const channelText = (guild, id) => (id && guild.channels.cache.get(id) ? `<#${id}>` : '*à choisir*');
const SWITCHES = [
  ['anywhere', 'Commandes partout', 'Les commandes +pv marchent dans tous les salons'],
  ['panel', 'Panneau dans le salon', 'Une fiche de contrôle dans chaque salon créé'],
  ['creatorMove', 'Le créateur peut déplacer', 'Il peut déplacer les membres de son salon'],
  ['hidden', 'Salon invisible au départ', 'Seul le créateur le voit'],
];

function renderSettings(guild, userId, page = 'main') {
  const st = state(guild.id);
  const id = (a) => `tv_s_${a}:${userId}`;
  const c = new ContainerBuilder();
  const head = (title, sub) => {
    c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(`## ${title}${sub ? `\n${sub}` : ''}`)).setButtonAccessory(btn(id('main'), 'Retour')));
  };
  const part = (text, ...rows) => {
    c.addSeparatorComponents(sep()).addTextDisplayComponents(td(text));
    if (rows.length) c.addActionRowComponents(...rows);
  };
  const side = (text, action, label) => c.addSectionComponents(new SectionBuilder().addTextDisplayComponents(td(text)).setButtonAccessory(btn(id(action), label)));
  // Un salon ou un rôle supprimé en choix par défaut ferait refuser le message.
  const channelMenu = (action, placeholder, current, types) => {
    const m = new ChannelSelectMenuBuilder().setCustomId(id(action)).setPlaceholder(placeholder).setChannelTypes(...types).setMinValues(0).setMaxValues(1);
    if (current && guild.channels.cache.has(current)) m.setDefaultChannels(current);
    return row(m);
  };
  const roleMenu = (action, placeholder, ids) => {
    const m = new RoleSelectMenuBuilder().setCustomId(id(action)).setPlaceholder(placeholder).setMinValues(0).setMaxValues(25);
    const valid = ids.filter((r) => guild.roles.cache.has(r));
    if (valid.length) m.setDefaultRoles(valid);
    return row(m);
  };

  if (page === 'roles') {
    head('Rôles des vocaux temporaires');
    part('**Rôles obligatoires**\n-# Il en faut un pour créer un salon. Aucun choisi : tout le monde peut.', roleMenu('req', 'Choisis les rôles obligatoires', st.required));
    part('**Rôles interdits**\n-# Un membre qui en a un ne peut pas créer de salon.', roleMenu('forb', 'Choisis les rôles interdits', st.forbidden));
    c.addActionRowComponents(row(btn(id('clearroles'), 'Tout retirer')));
  } else if (page === 'cmds') {
    head('Commandes +pv');
    part('**Commandes allumées**', row(new StringSelectMenuBuilder().setCustomId(id('cmdon')).setPlaceholder('Choisis les commandes autorisées')
      .setMinValues(0).setMaxValues(PV_COMMANDS.length)
      .addOptions(PV_COMMANDS.map(([k, usage]) => ({ value: k, label: `pv ${k}`, description: usage, default: !st.disabled.includes(k) })))));
  } else {
    c.addTextDisplayComponents(td('## Vocaux temporaires'));
    c.addSeparatorComponents(sep());
    side(`**Salon à rejoindre**\n${channelText(guild, st.sourceId)}\n-# Celui qui y entre reçoit son propre salon.`, 'auto', 'Tout créer pour moi');
    c.addActionRowComponents(channelMenu('src', 'Choisis le salon vocal à rejoindre', st.sourceId, VOICE_TYPES));
    part(`**Catégorie**\n${channelText(guild, st.categoryId)}`, channelMenu('cat', 'Choisis la catégorie des salons créés', st.categoryId, [ChannelType.GuildCategory]));
    side(`**Catégorie de secours**\n${channelText(guild, st.backupCategoryId)}\n-# Utilisée quand la première est pleine.`, 'newcat', 'Créer');
    c.addActionRowComponents(channelMenu('bcat', 'Choisis la catégorie de secours', st.backupCategoryId, [ChannelType.GuildCategory]));
    c.addSeparatorComponents(sep());
    side(`**Nom des salons créés**\n${clean(st.name, 90)}`, 'name', 'Modifier');
    side(`**Limite de places**\n${st.limit || 'sans limite'}`, 'limit', 'Modifier');
    part('**Ce qui est allumé**', row(new StringSelectMenuBuilder().setCustomId(id('on')).setPlaceholder('Rien n’est allumé')
      .setMinValues(0).setMaxValues(SWITCHES.length)
      .addOptions(SWITCHES.map(([value, label, description]) => ({ value, label, description, default: st[value] })))));
    c.addSeparatorComponents(sep());
    c.addActionRowComponents(row(btn(id('roles'), 'Rôles'), btn(id('cmds'), 'Commandes'), btn(id('reset'), 'Remettre à zéro')));
    c.addTextDisplayComponents(td('-# « Remettre à zéro » supprime les salons temporaires ouverts.'));
  }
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
  if (interaction.user.id !== userId) return interaction.reply(ephBox("Ce menu ne t'appartient pas."));
  const guild = interaction.guild;
  const st = state(guild.id);
  const refresh = (page) => interaction.update(renderSettings(guild, userId, page));

  if (interaction.isModalSubmit()) {
    const v = interaction.fields.getTextInputValue('v').trim();
    if (action === 'name') st.name = v.slice(0, 90) || '(user.name)';
    if (action === 'limit') {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 99) return interaction.reply(ephBox('Donne un nombre entre 0 (illimité) et 99.'));
      st.limit = n;
    }
    save();
    return interaction.update(renderSettings(guild, userId, 'main'));
  }
  if (interaction.isButton()) {
    switch (action) {
      case 'roles': return refresh('roles');
      case 'cmds': return refresh('cmds');
      case 'name': return interaction.showModal(modal(`tv_m_name:${userId}`, 'Nom des salons créés', [['Nom ((user.name), (user.tag), (user.id))', short('v', true, { max: 90, value: st.name })]]));
      case 'limit': return interaction.showModal(modal(`tv_m_slimit:${userId}`, 'Limite de places', [['Nombre (0 = illimité)', short('v', true, { max: 2, value: st.limit })]]));
      case 'auto':
        await interaction.deferUpdate();
        try { await autoConfig(guild); } catch (e) { return interaction.followUp(ephBox(`Auto-configuration impossible : ${e.message}`)); }
        return interaction.editReply(renderSettings(guild, userId, 'main'));
      case 'newcat': {
        await interaction.deferUpdate();
        const cat = await guild.channels.create({ name: 'Vocaux temporaires 2', type: ChannelType.GuildCategory, reason: 'Vocaux temporaires : catégorie de secours' }).catch(() => null);
        if (cat) { st.backupCategoryId = cat.id; save(); }
        return interaction.editReply(renderSettings(guild, userId, 'main'));
      }
      case 'reset': {
        await interaction.deferReply({ flags: EPH });
        const n = await resetChannels(guild);
        return interaction.editReply({ components: [ctr(`**${n}** salon(s) temporaire(s) supprimé(s)`)], flags: V2, allowedMentions: NO_MENTIONS });
      }
      case 'clearroles':
        st.required = []; st.forbidden = [];
        save();
        return refresh('roles');
      default: return refresh('main');
    }
  }
  if (interaction.isChannelSelectMenu()) {
    const ch = interaction.channels.first() || null;
    if (action === 'cat') st.categoryId = ch?.id || null;
    else if (action === 'src') st.sourceId = ch?.id || null;
    else if (action === 'bcat') st.backupCategoryId = ch?.id || null;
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
  if (interaction.isStringSelectMenu()) {
    const on = interaction.values;
    if (action === 'on') for (const [k] of SWITCHES) st[k] = on.includes(k);
    else if (action === 'cmdon') st.disabled = PV_COMMANDS.map(([k]) => k).filter((k) => !on.includes(k));
    else return refresh('main');
    save();
    return refresh(action === 'on' ? 'main' : 'cmds');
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
