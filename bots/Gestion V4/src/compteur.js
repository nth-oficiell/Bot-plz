const {
  ButtonBuilder, ButtonStyle, ActionRowBuilder, SectionBuilder, StringSelectMenuBuilder,
  ChannelSelectMenuBuilder, ChannelType, MessageFlags, ModalBuilder, LabelBuilder, PermissionFlagsBits,
} = require('discord.js');
const store = require('./store');
const { td, sep, V2, GRAY, short, ContainerBuilder } = require('./ui');
const { payload } = require('./core');
const box = (body, title = 'Compteurs') => payload({ title, body, ephemeral: true, footer: '© Glow Bots' });
const COUNTER_VARS = [
  '(guild.name)', '(guild.id)', '(guild.members)', '(guild.bots)', '(guild.human)', '(guild.online)', '(guild.offline)',
  '(guild.boost)', '(guild.channels)', '(guild.roles)', '(guild.voice)', '(guild.stream)', '(guild.cam)', '(guild.mute)',
  '(guild.deaf)', '(guild.unmute)', '(guild.members-ID_ROLE)', '(bot.guilds)', '(bot.users)', '(bot.channels)', '(bot.roles)', '(bot.emojis)',
  '(random.N)',
];

const KEY = 'compteurs';
const MAX = 10;
const INTERVAL_MS = 7 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000; // Discord : 2 renommages par salon toutes les 10 minutes
const renames = new Map();
const TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildCategory];

const list = (guildId) => store.peek(guildId, KEY)?.list || [];
const save = (guildId, items) => store.set(guildId, KEY, { list: items });

function format(text, guild) {
  const members = [...guild.members.cache.values()];
  const voice = [...guild.voiceStates.cache.values()].filter((v) => v.channelId);
  const online = members.filter((m) => m.presence && m.presence.status !== 'offline').length;
  const bots = members.filter((m) => m.user.bot).length;
  const client = guild.client;
  const map = {
    'guild.name': guild.name,
    'guild.id': guild.id,
    'guild.createdat': new Date(guild.createdTimestamp || 0).toLocaleDateString('fr-FR'),
    'guild.createddate': new Date(guild.createdTimestamp || 0).toLocaleString('fr-FR'),
    'bot.channels': client.channels?.cache.size || 0,
    'bot.roles': client.guilds.cache.reduce((n, g) => n + (g.roles?.cache.size || 0), 0),
    'bot.emojis': client.emojis?.cache.size || 0,
    'guild.members': guild.memberCount,
    'guild.bots': bots,
    'guild.human': guild.memberCount - bots,
    'guild.online': online,
    'guild.offline': Math.max(0, guild.memberCount - online),
    'guild.boost': guild.premiumSubscriptionCount || 0,
    'guild.channels': guild.channels.cache.filter((c) => !c.isThread()).size,
    'guild.roles': guild.roles.cache.size - 1,
    'guild.voice': voice.length,
    'guild.stream': voice.filter((v) => v.streaming).length,
    'guild.cam': voice.filter((v) => v.selfVideo).length,
    'guild.mute': voice.filter((v) => v.mute).length,
    'guild.deaf': voice.filter((v) => v.deaf).length,
    'guild.unmute': voice.filter((v) => !v.mute).length,
    'bot.guilds': client.guilds.cache.size,
    'bot.users': client.guilds.cache.reduce((n, g) => n + g.memberCount, 0),
  };
  const random = text.replace(/\(random\.(\d{1,9})\)/gi, (m, n) => String(1 + Math.floor(Math.random() * Math.max(1, Number(n)))));
  return random.replace(/\(([a-z.]+)(?:-(\d{17,20}))?\)/gi, (m, key, id) => {
    const k = key.toLowerCase();
    if (id) return k === 'guild.members' ? String(members.filter((x) => x.roles.cache.has(id)).length) : m;
    return k in map ? String(map[k]) : m;
  });
}

async function loadMembers(guild) {
  if (guild.members.cache.size < guild.memberCount) {
    await guild.members.fetch({ withPresences: true }).catch((e) => console.error('[compteur membres]', e.message));
  }
}

// Renvoie null si tout va bien, sinon la raison de l'échec
async function apply(guild, counter) {
  const channel = guild.channels.cache.get(counter.channelId);
  if (!channel) return 'salon introuvable';
  const name = format(counter.text, guild).trim().slice(0, 100);
  if (!name) return 'le texte est vide';
  if (counter.last === name) return null;
  if (!channel.manageable) return 'il me manque la permission de modifier ce salon';
  const recent = (renames.get(channel.id) || []).filter((t) => Date.now() - t < WINDOW_MS);
  if (recent.length >= 2) return 'limite Discord atteinte, mise à jour au prochain passage';
  renames.set(channel.id, [...recent, Date.now()]);
  try {
    await channel.setName(name, 'Compteur');
  } catch (e) {
    return e.message;
  }
  counter.last = name;
  return null;
}

async function refresh(guild) {
  const items = list(guild.id);
  if (!items.length) return;
  await loadMembers(guild);
  for (const counter of items) await apply(guild, counter);
  // On relit la liste : un compteur a pu être supprimé pendant la mise à jour
  save(guild.id, list(guild.id).map((c) => items.find((i) => i.channelId === c.channelId && i.text === c.text) || c));
}

let timer = null;
function start(client) {
  if (timer) return;
  const run = async () => {
    for (const id of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(id);
      if (guild) await refresh(guild).catch((e) => console.error('[compteur]', e));
    }
  };
  run();
  timer = setInterval(run, INTERVAL_MS);
  timer.unref?.();
}

function render(guild) {
  const items = list(guild.id);
  const c = new ContainerBuilder().setAccentColor(GRAY)
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(td('## Paramètres des compteurs'))
      .setButtonAccessory(new ButtonBuilder().setCustomId('cpt_vars').setLabel('Variables').setStyle(ButtonStyle.Secondary)))
    .addTextDisplayComponents(td('> Clique sur Variables pour voir la liste des variables disponibles'))
    .addSeparatorComponents(sep());

  if (items.length) {
    c.addTextDisplayComponents(td(items.map((i) => `**${i.text}** : <#${i.channelId}>`).join('\n')));
  }
  const menu = new StringSelectMenuBuilder().setCustomId('cpt_pick')
    .setPlaceholder(!items.length ? "Aucun compteur n'a été créé" : 'Supprimer un compteur');
  if (items.length) {
    menu.addOptions(items.map((i) => ({
      label: i.text.slice(0, 100),
      description: `#${guild.channels.cache.get(i.channelId)?.name || 'salon supprimé'}`.slice(0, 100),
      value: i.channelId,
    })));
  } else {
    menu.addOptions({ label: 'Aucun', value: 'none' }).setDisabled(true);
  }

  c.addActionRowComponents(new ActionRowBuilder().addComponents(menu))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('cpt_new').setLabel('Créer un nouveau compteur').setStyle(ButtonStyle.Secondary).setDisabled(items.length >= MAX),
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('cpt_refresh').setLabel('Rafraîchir les compteurs').setStyle(ButtonStyle.Primary).setDisabled(!items.length),
    ))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# Les données des compteurs sont rafraîchies toutes les 7 minutes · © Glow Bots'));

  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

function builderModal() {
  const select = new ChannelSelectMenuBuilder().setCustomId('salon').setChannelTypes(...TYPES).setRequired(true);
  const input = short('texte', true, { max: 100, placeholder: 'Exemple : Membres : (guild.members)' });
  return new ModalBuilder()
    .setCustomId('cpt_modal')
    .setTitle('Counter Builder')
    .addLabelComponents(
      new LabelBuilder().setLabel('Salon').setChannelSelectMenuComponent(select),
      new LabelBuilder().setLabel('Texte').setTextInputComponent(input),
    );
}

const open = (message) => message.channel.send(render(message.guild));

function allowed(i) {
  if (i.guild?.ownerId === i.user.id) return true;
  if (i.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  return require('./permctx').isBypass();
}

async function onInteraction(i) {
  if (!allowed(i)) return i.reply(box("Tu n'as pas la permission de gérer les compteurs.", 'Accès refusé'));
  const action = i.customId;
  const items = list(i.guildId);

  if (action === 'cpt_vars') return i.reply(payload({ title: 'Variables des compteurs', body: COUNTER_VARS.map((v) => `• \`${v}\``).join('\n'), ephemeral: true, footer: '© Glow Bots' }));
  if (action === 'cpt_new') return i.showModal(builderModal());

  if (action === 'cpt_pick') {
    const counter = items.find((c) => c.channelId === i.values[0]);
    if (!counter) return i.update(render(i.guild));
    save(i.guildId, items.filter((c) => c !== counter));
    return i.update(render(i.guild));
  }

  if (action === 'cpt_refresh') {
    await i.deferUpdate();
    await refresh(i.guild);
    return i.editReply(render(i.guild));
  }

  if (action === 'cpt_modal') {
    const channel = i.fields.getSelectedChannels('salon').first();
    const text = i.fields.getTextInputValue('texte').trim();
    if (!channel || !text) return i.reply(box('Salon ou texte invalide.'));
    const others = items.filter((c) => c.channelId !== channel.id);
    if (others.length >= MAX) return i.reply(box(`Limite de ${MAX} compteurs atteinte.`));
    const counter = { channelId: channel.id, text };
    await i.deferUpdate();
    save(i.guildId, [...others, counter]);
    await loadMembers(i.guild);
    const error = await apply(i.guild, counter);
    save(i.guildId, list(i.guildId));
    await i.editReply(render(i.guild));
    if (error) await i.followUp(box(`Compteur enregistré, mais salon non renommé : ${error}.`));
  }
}

module.exports = { open, onInteraction, start, refresh, render, builderModal, format };
