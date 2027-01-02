const { ActivityType } = require('discord.js');
const store = require('./store');
const { fiche, menu, btn, buttons, roles } = require('./kit');
const { ephemeral, short, modal } = require('./ui');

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
      if (role.permissions.any(require('./msgrole').DANGEROUS)) return interaction.reply(ephemeral('Ce rôle a des permissions de modération : n’importe qui pourrait l’avoir avec son statut. Choisis un rôle sans ces permissions.'));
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
