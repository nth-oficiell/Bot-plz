// +signmenu : signalement d'un membre en vocal. Aucun emoji classique (emojis du pack seulement), aucune couleur de container.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, RoleSelectMenuBuilder, ChannelSelectMenuBuilder,
  StringSelectMenuBuilder, ChannelType, MessageFlags, PermissionFlagsBits: P,
} = require('discord.js');
const store = require('./store');
const appemojis = require('./appemojis');
const { td, sep, V2, ephemeral, ContainerBuilder } = require('./ui');

const KEY = 'signalement';
const REPORT_COOLDOWN = 5 * 60 * 1000; // même membre signalé par la même personne
const reported = new Map();
const prompts = new Map();            // message envoyé dans le chat du vocal, supprimé au départ

const config = (guildId) => store.get(guildId, KEY, { enabled: false, roleId: null, channelId: null });

// Emoji du pack, ou rien s'il n'est pas installé (jamais d'emoji classique).
const getEmoji = (key, client) => {
  const name = `gl_${String(key).replace('-', '_')}`;
  const e = client?.application?.emojis?.cache?.find((x) => x.name === name);
  if (e) return e;
  return typeof appemojis.get === 'function' ? appemojis.get(key) : null;
};
const em = (key, client) => { const e = getEmoji(key, client); return e ? `${e} ` : ''; };
function button(id, label, style, emojiKey, client) {
  const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
  const e = getEmoji(emojiKey, client);
  if (e) b.setEmoji({ id: e.id, name: e.name, animated: !!e.animated });
  return b;
}

// ---------- Panneau de réglage ----------
function problems(guild, cfg) {
  const out = [];
  const ch = cfg.channelId && guild.channels.cache.get(cfg.channelId);
  const role = cfg.roleId && guild.roles.cache.get(cfg.roleId);
  if (!role) out.push('Choisis le rôle à ping.');
  if (!ch) out.push('Choisis le salon de signalement.');
  if (ch && !ch.permissionsFor(guild.members.me)?.has([P.ViewChannel, P.SendMessages])) out.push(`Je ne peux pas écrire dans <#${ch.id}>.`);
  if (ch && role && !role.mentionable && !ch.permissionsFor(guild.members.me)?.has(P.MentionEveryone)) {
    out.push('Le rôle ne sera pas notifié : rends-le mentionnable ou donne-moi « Mentionner tous les rôles ».');
  }
  return out;
}

function panel(guild, userId) {
  const cfg = config(guild.id);
  const roleMenu = new RoleSelectMenuBuilder().setCustomId(`sig_role:${userId}`).setPlaceholder('Rôle à ping');
  if (cfg.roleId && guild.roles.cache.has(cfg.roleId)) roleMenu.setDefaultRoles(cfg.roleId);
  const chanMenu = new ChannelSelectMenuBuilder().setCustomId(`sig_chan:${userId}`).setPlaceholder('Salon de signalement')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  if (cfg.channelId && guild.channels.cache.has(cfg.channelId)) chanMenu.setDefaultChannels(cfg.channelId);
  const issues = problems(guild, cfg);
  const client = guild.client;

  const c = new ContainerBuilder()
    .addTextDisplayComponents(td(`## ${em('staff-shield', client)}Signalement vocal`))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td([
      `**État :** ${cfg.enabled ? `${em('whitetick', client)}Activé` : `${em('ban', client)}Désactivé`}`,
      `**Rôle ping :** ${cfg.roleId ? `<@&${cfg.roleId}>` : 'Aucun'}`,
      `**Salon de signalement :** ${cfg.channelId ? `<#${cfg.channelId}>` : 'Aucun'}`,
      ...issues.map((t) => `${em('warning', client)}${t}`),
    ].join('\n')))
    .addActionRowComponents(new ActionRowBuilder().addComponents(roleMenu))
    .addActionRowComponents(new ActionRowBuilder().addComponents(chanMenu))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button(`sig_on:${userId}`, 'Activer', ButtonStyle.Success, 'whitetick', client).setDisabled(cfg.enabled),
      button(`sig_off:${userId}`, 'Désactiver', ButtonStyle.Danger, 'ban', client).setDisabled(!cfg.enabled),
    ));
  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

const open = (message) => message.channel.send(panel(message.guild, message.author.id));

// ---------- Message envoyé quand un membre rejoint un vocal ----------
function prompt(guildId, userId, client) {
  const c = new ContainerBuilder()
    .addTextDisplayComponents(td(`## <@${userId}>`))
    .addSeparatorComponents(sep(true))
    .addTextDisplayComponents(td([
      '**Insultes, harcèlement, contenu choquant ?**',
      'Préviens la modération sans quitter le vocal.',
    ].join('\n')))
    .addSeparatorComponents(sep(true))
    .addTextDisplayComponents(td([
      `${em('locked', client)}Le membre signalé ne saura jamais que c'est toi`,
      `${em('zap', client)}L'équipe est alertée immédiatement`,
    ].join('\n')))
    .addSeparatorComponents(sep(true))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      button(`sig_go:${guildId}`, 'Signaler un membre de ce vocal', ButtonStyle.Danger, 'warning', client),
    ))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# Les signalements abusifs sont sanctionnés.'));
  return { components: [c], flags: V2, allowedMentions: { parse: [], users: [userId] } };
}

async function onVoiceState(oldState, newState) {
  if (oldState.channelId === newState.channelId) return;
  const member = newState.member || oldState.member;
  const guild = newState.guild;
  if (!member || member.user.bot) return;
  const key = `${guild.id}:${member.id}`;
  const old = prompts.get(key);
  if (old) { prompts.delete(key); old.delete().catch(() => {}); }
  const joined = newState.channelId;
  if (!joined || joined === guild.afkChannelId || !store.peek(guild.id, KEY)?.enabled) return;

  // Laisse le temps aux vocaux temporaires de déplacer le membre.
  await new Promise((r) => setTimeout(r, 1500));
  const channel = guild.voiceStates.cache.get(member.id)?.channel;
  if (!channel || channel.id !== joined) return;

  const sent = await channel.send(prompt(guild.id, member.id, guild.client))
    .catch((e) => { console.error(`[signalement] envoi impossible dans ${channel.id} : ${e.message}`); return null; });
  if (!sent) return;
  if (guild.voiceStates.cache.get(member.id)?.channelId !== joined) return sent.delete().catch(() => {});
  prompts.set(key, sent);
}

// ---------- Interactions ----------
const priv = (components) => ({ components, flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
const box = (text, rows = []) => {
  const c = new ContainerBuilder().addTextDisplayComponents(td(text));
  for (const r of rows) c.addActionRowComponents(r);
  return c;
};

async function startReport(i, guildId) {
  const guild = i.client.guilds.cache.get(guildId);
  if (!guild || !store.peek(guildId, KEY)?.enabled) return i.reply(ephemeral('Le signalement est désactivé sur ce serveur.'));
  const channel = guild.voiceStates.cache.get(i.user.id)?.channel;
  if (!channel) return i.reply(ephemeral('Rejoins d’abord le vocal concerné.'));
  const members = [...channel.members.values()].filter((m) => m.id !== i.user.id && !m.user.bot);
  if (!members.length) return i.reply(ephemeral('Il n’y a personne d’autre à signaler dans ce vocal.'));

  const rows = [];
  for (let n = 0; n < members.length && rows.length < 5; n += 25) {
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`sig_pick:${guildId}:${channel.id}:${rows.length}`)
        .setPlaceholder('Choisis le membre à signaler')
        .addOptions(members.slice(n, n + 25).map((m) => ({
          label: m.displayName.slice(0, 100), description: m.user.username.slice(0, 100), value: m.id,
        }))),
    ));
  }
  return i.reply(priv([box(`Qui veux-tu signaler dans <#${channel.id}> ?`, rows)]));
}

async function sendReport(i, guildId, voiceId) {
  const guild = i.client.guilds.cache.get(guildId);
  const cfg = guild && store.peek(guildId, KEY);
  if (!cfg?.enabled) return i.reply(ephemeral('Le signalement est désactivé sur ce serveur.'));
  const target = i.values[0];
  const key = `${guildId}:${i.user.id}:${target}`;
  if (Date.now() - (reported.get(key) || 0) < REPORT_COOLDOWN) return i.reply(ephemeral('Tu as déjà signalé ce membre, l’équipe est prévenue.'));
  reported.set(key, Date.now());
  await i.deferUpdate();

  const channel = guild.channels.cache.get(cfg.channelId);
  const link = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Rejoindre le vocal')
    .setURL(`https://discord.com/channels/${guildId}/${voiceId}`);
  const e = getEmoji('bell', i.client);
  if (e) link.setEmoji({ id: e.id, name: e.name, animated: !!e.animated });
  const report = box(
    `<@&${cfg.roleId}> Est-ce que tu pourrais aller voir ce vocal ? Car <@${i.user.id}> a signalé <@${target}>.`,
    [new ActionRowBuilder().addComponents(link)],
  );
  const sent = await channel?.send({ components: [report], flags: V2, allowedMentions: { parse: [], roles: [cfg.roleId] } })
    .catch((err) => { console.error(`[signalement] ${err.message}`); return null; });
  if (!sent) reported.delete(key);
  return i.editReply({
    components: [box(sent ? `${em('whitetick', i.client)}Signalement envoyé à la modération.` : `${em('warning', i.client)}Envoi impossible, préviens un membre du staff.`)],
    flags: V2, allowedMentions: { parse: [] },
  });
}

async function onInteraction(i) {
  const [action, a, b] = i.customId.split(':');
  if (action === 'sig_go') return startReport(i, a);
  if (action === 'sig_pick') return sendReport(i, a, b);

  if (i.user.id !== a) return i.reply(ephemeral('Ce menu ne t’appartient pas.'));
  const cfg = config(i.guildId);
  if (action === 'sig_role') {
    if (i.values[0] === i.guildId) return i.reply(ephemeral('Le rôle @everyone n’est pas autorisé.'));
    cfg.roleId = i.values[0];
  } else if (action === 'sig_chan') cfg.channelId = i.values[0];
  else if (action === 'sig_on') {
    if (!i.guild.roles.cache.has(cfg.roleId) || !i.guild.channels.cache.has(cfg.channelId)) {
      return i.reply(ephemeral('Choisis d’abord le rôle à ping et le salon de signalement.'));
    }
    cfg.enabled = true;
  } else if (action === 'sig_off') cfg.enabled = false;
  store.save();
  return i.update(panel(i.guild, a));
}

module.exports = { open, onInteraction, onVoiceState };
