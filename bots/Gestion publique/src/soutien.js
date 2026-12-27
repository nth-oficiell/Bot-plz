const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, RoleSelectMenuBuilder,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ActivityType,
} = require('discord.js');
const store = require('./store');
const { td, sep, V2, ephemeral, short, modal, ContainerBuilder } = require('./ui');

const KEY = 'soutien';
const DEFAULTS = { statusEnabled: false, tagEnabled: false, statusRole: null, tagRole: null, messages: [] };
const MAX_MESSAGES = 2; // version publique
const settings = (guildId) => {
  const s = store.get(guildId, KEY, DEFAULTS);
  if (s.messages.length > MAX_MESSAGES) s.messages.length = MAX_MESSAGES;
  return s;
};

function render(guild, userId) {
  const s = settings(guild.id);
  const id = (action) => `sou_${action}:${userId}`;
  const toggle = (action, on) => new ButtonBuilder().setCustomId(id(action)).setEmoji(on ? '✅' : '❌')
    .setStyle(on ? ButtonStyle.Success : ButtonStyle.Danger);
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

  const c = new ContainerBuilder()
    .addTextDisplayComponents(td('## ⚙️ Paramètres du rôle soutien'))
    .addSeparatorComponents(sep())
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('**Statut du soutien**')).setButtonAccessory(toggle('tstatus', s.statusEnabled)))
    .addSectionComponents(new SectionBuilder().addTextDisplayComponents(td('**Statut du tagrole**')).setButtonAccessory(toggle('ttag', s.tagEnabled)))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('**Rôle de status**'))
    .addActionRowComponents(roleSelect('rstatus', s.statusRole))
    .addTextDisplayComponents(td('**Rôle de tag**'))
    .addActionRowComponents(roleSelect('rtag', s.tagRole))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(`**Messages acceptés (${s.messages.length}/${MAX_MESSAGES})**\n${list}`))
    .addActionRowComponents(new ActionRowBuilder().addComponents(msgMenu))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(id('add')).setLabel('Ajouter un message accepté').setStyle(ButtonStyle.Secondary).setDisabled(s.messages.length >= MAX_MESSAGES),
      new ButtonBuilder().setCustomId(id('clear')).setLabel('Tout supprimer').setStyle(ButtonStyle.Secondary).setDisabled(!s.messages.length),
    ));

  return { components: [c], flags: V2 };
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

  // Un même rôle peut servir au statut et au tag : on le garde si l'une des deux conditions est remplie,
  // sinon l'une le donnait et l'autre le retirait juste après.
  const wants = new Map();
  const want = (roleId, ok, why) => { if (ok || !wants.has(roleId)) wants.set(roleId, { ok, why }); };

  if (s.statusEnabled && s.statusRole) {
    const p = member.presence;
    // Sans présence (hors ligne, invisible, pas encore reçue) : on ne touche à rien.
    if (p && p.status !== 'offline') {
      const custom = p.activities.find((a) => a.type === ActivityType.Custom);
      const text = (custom?.state || '').toLowerCase();
      const ok = !!text && s.messages.slice(0, MAX_MESSAGES).some((m) => text.includes(m.toLowerCase()));
      want(s.statusRole, ok, 'Soutien : message accepté dans le statut');
    } else if (s.statusRole === s.tagRole) want(s.statusRole, member.roles.cache.has(s.statusRole), '');
  }

  if (s.tagEnabled && s.tagRole) {
    const pg = member.user.primaryGuild;
    const ok = !!pg && pg.identityEnabled !== false && pg.identityGuildId === member.guild.id;
    want(s.tagRole, ok, 'Soutien : tag du serveur porté');
  }

  for (const [roleId, w] of wants) await setRole(member, roleId, w.ok, w.why || 'Soutien');
}

async function applyGuild(guild) {
  const s = store.peek(guild.id, KEY);
  if (!s || (!s.statusEnabled && !s.tagEnabled)) return;
  // Le shard peut ne pas être prêt (reconnexion, démarrage) : on ne fetch que s'il est connecté
  try {
    const ready = alive(guild.client) && guild.shard && guild.client.ws.shards.has(guild.shardId) && guild.shard.status === 0;
    if (ready) await guild.members.fetch({ withPresences: true });
  } catch {}
  for (const member of guild.members.cache.values()) await checkMember(member).catch(() => {});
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

// Un seul démarrage par client : quand le manager relance le bot, le module reste en cache
// mais le client change. On lie donc les timers au client et on les arrête quand il est détruit.
const started = new WeakSet();
const alive = (client) => !!client && !client.ws?.destroyed && !!client.isReady?.();

function start(client) {
  if (started.has(client)) return;
  started.add(client);
  const stopped = () => !!client.ws?.destroyed;

  const run = async () => {
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (guild && alive(client)) await applyGuild(guild).catch((e) => console.error(e));
    }
  };
  const boot = () => {
    if (stopped()) return;
    if (alive(client)) run().catch((e) => console.error(e));
    else setTimeout(boot, 5000);
  };
  setTimeout(boot, 5000);

  const timer = setInterval(() => {
    if (stopped()) return clearInterval(timer);
    if (!alive(client)) return;
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (guild) for (const m of guild.members.cache.values()) checkMember(m).catch(() => {});
    }
  }, 5 * 60 * 1000);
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
