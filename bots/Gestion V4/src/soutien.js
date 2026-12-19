const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ActivityType,
} = require('discord.js');
const store = require('./store');
const { td, sep, V2, GRAY, ephemeral, short, modal, ContainerBuilder } = require('./ui');

const KEY = 'soutien';
const DEFAULTS = { statusEnabled: false, tagEnabled: false, statusRole: null, tagRole: null, messages: [] };
const MAX_MESSAGES = 25;
const settings = (guildId) => store.get(guildId, KEY, DEFAULTS);

function render(guild, userId) {
  const s = settings(guild.id);
  const id = (action) => `sou_${action}:${userId}`;
  const toggle = (action, on) => new ButtonBuilder().setCustomId(id(action)).setEmoji(on ? '✅' : '❌')
    .setLabel(on ? 'Activé' : 'Désactivé').setStyle(ButtonStyle.Secondary);
  const roleSelect = (action, roleId) => {
    const m = new RoleSelectMenuBuilder().setCustomId(id(action)).setPlaceholder('Fais un choix').setMinValues(0).setMaxValues(1);
    if (roleId && guild.roles.cache.has(roleId)) m.setDefaultRoles(roleId);
    return new ActionRowBuilder().addComponents(m);
  };

  const list = s.messages.length ? s.messages.map((m) => `- \`${m.replace(/`/g, "'")}\``).join('\n') : 'Aucun message défini';

  const msgMenu = new StringSelectMenuBuilder().setCustomId(id('rm')).setPlaceholder('Messages acceptés configurés')
    .setDisabled(!s.messages.length);
  if (s.messages.length) {
    msgMenu.addOptions(s.messages.map((m, i) =>
      new StringSelectMenuOptionBuilder().setLabel(m.slice(0, 100)).setValue(String(i)).setDescription('Retirer ce message')));
  } else {
    msgMenu.addOptions(new StringSelectMenuOptionBuilder().setLabel('Aucun message').setValue('none'));
  }

  const c = new ContainerBuilder().setAccentColor(GRAY)
    .addTextDisplayComponents(td('## 🌟 Paramètres du rôle soutien'))
    .addSeparatorComponents(sep())
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('**Rôle selon le statut Discord**\n-# Le membre porte un message accepté dans son statut personnalisé')).setButtonAccessory(toggle('tstatus', s.statusEnabled)))
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('**Rôle selon le tag du serveur**\n-# Le membre affiche le tag du serveur sur son profil')).setButtonAccessory(toggle('ttag', s.tagEnabled)))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Rôle de status**'))
    .addActionRowComponents(roleSelect('rstatus', s.statusRole))
    .addTextDisplayComponents(td('**Rôle de tag**'))
    .addActionRowComponents(roleSelect('rtag', s.tagRole))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`**Messages acceptés**\n${list}`))
    .addActionRowComponents(new ActionRowBuilder().addComponents(msgMenu))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('add')).setLabel('Ajouter un message accepté').setEmoji('➕').setStyle(ButtonStyle.Secondary).setDisabled(s.messages.length >= MAX_MESSAGES),
      new ButtonBuilder().setCustomId(id('clear')).setLabel('Tout supprimer').setEmoji('🗑️').setStyle(ButtonStyle.Secondary).setDisabled(!s.messages.length),
    ))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# NexStudio • Gestion V4'));

  return { components: [c], flags: V2, allowedMentions: { parse: [] } };
}

async function setRole(member, roleId, want, reason) {
  const role = member.guild.roles.cache.get(roleId);
  if (!role || !role.editable) return;
  const has = member.roles.cache.has(roleId);
  if (want && !has) await member.roles.add(role, reason).catch(() => {});
  else if (!want && has) await member.roles.remove(role, reason).catch(() => {});
}

async function checkMember(member) {
  if (!member || member.user.bot) return;
  const s = store.peek(member.guild.id, KEY);
  if (!s) return;

  if (s.statusEnabled && s.statusRole) {
    const p = member.presence;
    if (p && p.status !== 'offline') {
      const custom = p.activities.find((a) => a.type === ActivityType.Custom);
      const text = (custom?.state || '').toLowerCase();
      const ok = !!text && s.messages.some((m) => text.includes(m.toLowerCase()));
      await setRole(member, s.statusRole, ok, 'Soutien : message accepté dans le statut');
    }
  }

  if (s.tagEnabled && s.tagRole) {
    const pg = member.user.primaryGuild;
    const ok = !!pg && pg.identityEnabled !== false && pg.identityGuildId === member.guild.id;
    await setRole(member, s.tagRole, ok, 'Soutien : tag du serveur porté');
  }
}

const applying = new Set();
async function applyGuild(guild) {
  const s = store.peek(guild.id, KEY);
  if (!s || (!s.statusEnabled && !s.tagEnabled)) return;
  if (applying.has(guild.id)) return;
  applying.add(guild.id);
  try {
    await guild.members.fetch({ withPresences: true }).catch(() => {});
    const members = [...guild.members.cache.values()];
    for (let n = 0; n < members.length; n += 10) {
      await Promise.all(members.slice(n, n + 10).map(m => checkMember(m).catch(() => {})));
    }
  } finally {
    applying.delete(guild.id);
  }
}

const lastUserFetch = new Map();
async function refreshUser(client, userId) {
  const now = Date.now();
  if (now - (lastUserFetch.get(userId) || 0) < 5 * 60 * 1000) return;
  lastUserFetch.set(userId, now);
  await client.users.fetch(userId, { force: true }).catch(() => {});
}

async function onPresence(newPresence) {
  const guild = newPresence?.guild;
  const s = guild && store.peek(guild.id, KEY);
  if (!s || (!s.statusEnabled && !s.tagEnabled)) return;
  start(newPresence.client);
  const member = newPresence.member;
  if (!member) return;
  if (s.tagEnabled && s.tagRole) await refreshUser(member.client, member.id);
  await checkMember(member);
}

async function onUserUpdate(newUser, client) {
  for (const gid of store.guildsWith(KEY)) {
    const member = client.guilds.cache.get(gid)?.members.cache.get(newUser.id);
    if (member) await checkMember(member);
  }
}

let started = false;
function start(client) {
  if (started) return;
  started = true;
  const run = async () => {
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (guild) await applyGuild(guild).catch((e) => console.error(e));
    }
  };
  setTimeout(run, 5000);
  setInterval(async () => {
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (!guild) continue;
      const members = [...guild.members.cache.values()];
      for (let n = 0; n < members.length; n += 15) {
        await Promise.all(members.slice(n, n + 15).map(m => checkMember(m).catch(() => {})));
      }
    }
  }, 5 * 60 * 1000).unref?.();
}

async function open(message) {
  const sent = await message.channel.send(render(message.guild, message.author.id)).catch((e) => console.error(e));
  return sent;
}

async function onInteraction(interaction) {
  const [head, ownerId] = interaction.customId.split(':');
  const action = head.slice(4);
  if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t\'appartient pas.'));
  const guild = interaction.guild;
  const s = settings(guild.id);
  const refresh = () => interaction.update(render(guild, ownerId));

  if (interaction.isButton()) {
    switch (action) {
      case 'tstatus': s.statusEnabled = !s.statusEnabled; break;
      case 'ttag': s.tagEnabled = !s.tagEnabled; break;
      case 'add': return interaction.showModal(modal(`sou_madd:${ownerId}`, 'Ajouter un message accepté soutien', [
        ['Message', short('text', true, { max: 100, placeholder: 'Exemple : .gg/snoway' })],
      ]));
      case 'clear': s.messages = []; break;
      default: return;
    }
    store.save();
    await refresh();
    applyGuild(guild).catch(() => {});
    return;
  }

  if (interaction.isRoleSelectMenu()) {
    const role = interaction.roles.first() || null;
    if (role) {
      if (role.id === guild.id || role.managed) return interaction.reply(ephemeral('Ce rôle ne peut pas être attribué par le bot.'));
      if (!role.editable) return interaction.reply(ephemeral('Ce rôle est au-dessus de mon rôle le plus haut : je ne peux pas l\'attribuer.'));
    }
    if (action === 'rstatus') s.statusRole = role?.id || null;
    else if (action === 'rtag') s.tagRole = role?.id || null;
    else return;
    store.save();
    await refresh();
    applyGuild(guild).catch(() => {});
    return;
  }

  if (interaction.isStringSelectMenu() && action === 'rm') {
    const i = Number(interaction.values[0]);
    if (Number.isInteger(i)) s.messages.splice(i, 1);
    store.save();
    await refresh();
    applyGuild(guild).catch(() => {});
    return;
  }

  if (interaction.isModalSubmit() && action === 'madd') {
    const text = interaction.fields.getTextInputValue('text').trim();
    if (!text) return interaction.reply(ephemeral('Message vide.'));
    if (s.messages.some((m) => m.toLowerCase() === text.toLowerCase())) return interaction.reply(ephemeral('Ce message est déjà dans la liste.'));
    if (s.messages.length >= MAX_MESSAGES) return interaction.reply(ephemeral(`Limite de ${MAX_MESSAGES} messages atteinte.`));
    s.messages.push(text);
    store.save();
    await refresh();
    applyGuild(guild).catch(() => {});
  }
}

async function openInteraction(interaction) {
  await interaction.reply(render(interaction.guild, interaction.user.id));
}

module.exports = { open, openInteraction, render, onInteraction, onPresence, onUserUpdate, checkMember, start };
