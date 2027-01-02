const { ActivityType } = require('discord.js');
const store = require('./store');
const { fiche, menu, btn, buttons, roles } = require('./kit');
const { ephemeral, short, modal } = require('./ui');

const KEY = 'soutien';
const DEFAULTS = { statusEnabled: false, tagEnabled: false, statusRole: null, tagRole: null, messages: [] };
const MAX_MESSAGES = 25;
const settings = (guildId) => store.get(guildId, KEY, DEFAULTS);

function render(guild, userId) {
  const s = settings(guild.id);
  const id = (action) => `sou_${action}:${userId}`;
  const state = (on, roleId) => `**État :** ${on ? 'activé' : 'désactivé'}\n**Rôle donné :** ${guild.roles.cache.has(roleId) ? `<@&${roleId}>` : '*à choisir*'}`;
  const toggle = (action, on) => btn(id(action), on ? 'Désactiver' : 'Activer');
  const rolePick = (action, roleId) => roles(id(action), 'Rôle à donner', guild.roles.cache.has(roleId) ? roleId : null);
  const list = s.messages.length ? s.messages.map((m) => `- \`${m.replace(/`/g, "'")}\``).join('\n') : '*aucun*';

  return fiche({
    title: 'Rôle de soutien',
    parts: [
      {
        text: `**Statut**\n-# Le rôle va aux membres dont le statut contient un des textes acceptés.\n${state(s.statusEnabled, s.statusRole)}`,
        side: toggle('tstatus', s.statusEnabled),
        rows: [rolePick('rstatus', s.statusRole)],
      },
      {
        text: `**Textes acceptés (${s.messages.length}/${MAX_MESSAGES})**\n${list}`,
        side: btn(id('add'), 'Ajouter', s.messages.length >= MAX_MESSAGES),
        rows: s.messages.length ? [
          menu(id('rm'), 'Retirer un texte accepté', s.messages.map((m, i) => [i, m])),
          buttons(btn(id('clear'), 'Tout retirer')),
        ] : [],
      },
      {
        text: `**Tag du serveur**\n-# Le rôle va aux membres qui portent le tag du serveur.\n${state(s.tagEnabled, s.tagRole)}`,
        side: toggle('ttag', s.tagEnabled),
        rows: [rolePick('rtag', s.tagRole)],
      },
    ],
  });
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
  }, 15 * 60 * 1000).unref?.();
}

async function open(message) {
  const sent = await message.channel.send(render(message.guild, message.author.id)).catch((e) => console.error(e));
  return sent;
}

async function onInteraction(interaction) {
  const [head, ownerId] = interaction.customId.split(':');
  const action = head.slice(4);
  if (interaction.user.id !== ownerId) return interaction.reply(ephemeral('Ce menu ne t’appartient pas.'));
  const guild = interaction.guild;
  const s = settings(guild.id);
  const refresh = () => interaction.update(render(guild, ownerId));

  if (interaction.isButton()) {
    switch (action) {
      case 'tstatus': s.statusEnabled = !s.statusEnabled; break;
      case 'ttag': s.tagEnabled = !s.tagEnabled; break;
      case 'add': return interaction.showModal(modal(`sou_madd:${ownerId}`, 'Ajouter un texte accepté', [
        ['Texte à mettre dans le statut', short('text', true, { max: 100, placeholder: 'Exemple : .gg/snoway' })],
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
      if (role.id === guild.id || role.managed) return interaction.reply(ephemeral('Je ne peux pas donner ce rôle.'));
      if (!role.editable) return interaction.reply(ephemeral('Ce rôle est au-dessus du mien : je ne peux pas le donner.'));
      if (role.permissions.any(require('./salonsroles').DANGEROUS)) return interaction.reply(ephemeral('Ce rôle a des permissions de modération : n’importe qui pourrait l’avoir avec son statut. Choisis un rôle sans ces permissions.'));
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
    if (!text) return interaction.reply(ephemeral('Écris un texte.'));
    if (s.messages.some((m) => m.toLowerCase() === text.toLowerCase())) return interaction.reply(ephemeral('Ce texte est déjà dans la liste.'));
    if (s.messages.length >= MAX_MESSAGES) return interaction.reply(ephemeral(`${MAX_MESSAGES} textes au maximum.`));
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
