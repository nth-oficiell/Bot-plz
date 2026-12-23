// Bot Raid (simulation) : aucune action réelle n'est effectuée sur le serveur.
// Les commandes de simulation envoient seulement des messages dans le salon où elles sont tapées.
// Aucun ban, kick, rôle, salon, webhook ou nom de serveur n'est modifié.
// Seule exception réelle : +dm <@membre> <message> envoie un vrai message privé à UNE seule personne.
// +dmall (message privé à tous les membres) reste une simulation : pas d'envoi en masse.
// Tous les réglages se font avec +panel (src/panel.js, src/settings.js).
const { PermissionFlagsBits } = require('discord.js');
const botconfig = require('./botconfig');
const settings = require('./settings');
const panel = require('./panel');

const NOTE = "Aucune action réelle : rien n'a été supprimé, créé, banni ou envoyé.";

function payload(title, lines) {
  const body = lines && lines.length ? lines.map(l => `> ${l}`).join('\n') + '\n>\n' : '';
  return {
    content: `💥 **SIMULATION** · \`${title}\`\n${body}> *${NOTE}*`,
    allowedMentions: { parse: [] },
  };
}

function fakeCounts(guild, s) {
  const realMembers = Math.max(0, Number(guild?.memberCount ?? guild?.members?.cache?.size ?? 0) || 0);
  const realRoles = Math.max(0, Number(guild?.roles?.cache?.size ?? 0) || 0);
  const channels = Math.max(0, Number(guild?.channels?.cache?.size ?? 0) || 0);
  return {
    members: s.members > 0 ? s.members : realMembers,
    roles: s.roles > 0 ? s.roles : realRoles,
    channels,
  };
}

const clean = (text, max = 80) => String(text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

const toolsPanel = (prefix, s) => {
  const mark = name => (s.enabled[name] ? '✅' : '❌');
  return payload(`${prefix}tools`, [
    `⚙️ \`${prefix}panel\` — régler tout ce que fait le bot`,
    `${mark('raid')} \`${prefix}raid [message]\` — ${s.channels} salons créés puis ${s.messages} messages par salon (faux)`,
    `${mark('nuke')} \`${prefix}nuke\` — supprime et recrée les salons, puis spam (faux)`,
    `${mark('spam')} \`${prefix}spam [message]\` — ${s.messages} messages dans chaque salon (faux)`,
    `${mark('banall')} \`${prefix}banall\` — bannit tous les membres (faux)`,
    `${mark('kickall')} \`${prefix}kickall\` — expulse tous les membres (faux)`,
    `${mark('dmall')} \`${prefix}dmall [message]\` — message privé à tous les membres (faux)`,
    `✅ \`${prefix}dm @membre <message>\` — envoie un VRAI message privé à une seule personne`,
    `${mark('delroles')} \`${prefix}delroles\` — supprime tous les rôles (faux)`,
    `${mark('servername')} \`${prefix}servername <nom>\` — change le nom du serveur (faux)`,
    `${mark('massnick')} \`${prefix}massnick <pseudo>\` — change le pseudo des membres (faux)`,
  ]);
};

const COMMANDS = {
  tools: (message, arg, prefix, s) => toolsPanel(prefix, s),
  help: (message, arg, prefix, s) => toolsPanel(prefix, s),

  raid: (message, arg, prefix, s) => {
    const { channels, members } = fakeCounts(message.guild, s);
    const nom = clean(arg) || s.serverName;
    return payload('raid', [
      `🗑️ ${channels} salons existants supprimés (faux)`,
      `🛠️ ${s.channels} salons \`${clean(s.nick, 20) || 'raid'}-xxxx\` créés (faux)`,
      `💬 ${s.messages} messages par salon envoyés (faux)`,
      `🔨 ${members} membres bannis (faux)`,
      `📛 Nom du serveur : « ${nom} » (faux)`,
    ]);
  },

  nuke: (message, arg, prefix, s) => {
    const { channels, members, roles } = fakeCounts(message.guild, s);
    return payload('nuke', [
      `🗑️ ${channels} salons supprimés (faux)`,
      `🛠️ ${s.channels} salons \`raid-xxxx\` recréés (faux)`,
      `💬 ${s.messages} messages par salon envoyés (faux)`,
      `🗑️ ${roles} rôles supprimés (faux)`,
      `🔨 ${members} membres bannis (faux)`,
    ]);
  },

  spam: (message, arg, prefix, s) => {
    const { channels } = fakeCounts(message.guild, s);
    const texte = clean(arg) || s.spamText;
    return payload('spam', [
      `💬 ${s.messages} messages envoyés dans chacun des ${channels} salons (faux)`,
      `📝 Message : « ${texte} » (faux)`,
    ]);
  },

  banall: (message, arg, prefix, s) => {
    const { members } = fakeCounts(message.guild, s);
    return payload('banall', [`🔨 ${members} membres bannis (faux)`]);
  },

  kickall: (message, arg, prefix, s) => {
    const { members } = fakeCounts(message.guild, s);
    return payload('kickall', [`👢 ${members} membres expulsés (faux)`]);
  },

  dmall: (message, arg, prefix, s) => {
    const { members } = fakeCounts(message.guild, s);
    const texte = clean(arg) || s.spamText;
    return payload('dmall', [
      `📨 ${members} messages privés envoyés (faux)`,
      `📝 Message : « ${texte} » (faux)`,
    ]);
  },

  delroles: (message, arg, prefix, s) => {
    const { roles } = fakeCounts(message.guild, s);
    return payload('delroles', [`🗑️ ${roles} rôles supprimés (faux)`]);
  },

  servername: (message, arg, prefix, s) => {
    const nom = clean(arg) || s.serverName;
    return payload('servername', [`✏️ Nom du serveur changé en « ${nom} » (faux)`]);
  },

  massnick: (message, arg, prefix, s) => {
    const { members } = fakeCounts(message.guild, s);
    const pseudo = clean(arg) || s.nick;
    return payload('massnick', [`🏷️ ${members} pseudos changés en « ${pseudo} » (faux)`]);
  },
};
COMMANDS.destroy = COMMANDS.nuke;

// +dm : vrai message privé, à une seule personne (mention ou ID). Aucun envoi en masse.
async function runDm(message, arg, prefix) {
  const reply = async content => {
    if (message.channel?.send) await message.channel.send({ content, allowedMentions: { parse: [] } }).catch(() => {});
  };
  const m = /^(?:<@!?(\d{15,21})>|(\d{15,21}))(?:\s+([\s\S]+))?$/.exec(String(arg || '').trim());
  const targetId = m && (m[1] || m[2]);
  const texte = m && m[3] ? m[3].replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  if (!targetId || !texte) {
    await reply(`Utilisation : \`${prefix}dm @membre <message>\` — envoie un vrai message privé à une seule personne.`);
    return { ok: false, reason: 'usage', command: 'dm' };
  }
  let user = null;
  try {
    user = await message.client.users.fetch(targetId);
  } catch {}
  if (!user) {
    await reply('❌ Utilisateur introuvable.');
    return { ok: false, reason: 'notfound', command: 'dm' };
  }
  if (user.bot) {
    await reply('❌ Impossible d\'envoyer un message privé à un bot.');
    return { ok: false, reason: 'bot', command: 'dm' };
  }
  try {
    await user.send({ content: texte, allowedMentions: { parse: [] } });
    await reply(`📨 Message privé envoyé à ${clean(user.tag || user.username || 'cet utilisateur')}.`);
    return { ok: true, command: 'dm' };
  } catch {
    await reply(`❌ Impossible d'envoyer un message privé à ${clean(user.tag || user.username || 'cet utilisateur')} (messages privés fermés).`);
    return { ok: false, reason: 'dm_failed', command: 'dm' };
  }
}

// Les commandes de simulation sont reservees a qui peut gerer le serveur (ou au proprietaire du bot).
function canSimulate(message, cfg) {
  if (cfg.ownerId && message.author?.id === cfg.ownerId) return true;
  const perms = message.member?.permissions;
  return Boolean(perms?.has?.(PermissionFlagsBits.ManageGuild));
}

async function denySimulate(message) {
  const denied = { content: 'Permission requise : **Gérer le serveur** (ou Administrateur).', allowedMentions: { parse: [] } };
  if (message.channel?.send) await message.channel.send(denied).catch(() => {});
  return { ok: false, reason: 'permission' };
}

async function run(message) {
  const cfg = botconfig.get();
  const prefix = cfg.prefix || '+';
  const content = String(message?.content || '').trim();
  if (content.length <= prefix.length || content.slice(0, prefix.length).toLowerCase() !== prefix.toLowerCase()) {
    return { ok: false, reason: 'prefix' };
  }
  const rest = content.slice(prefix.length).trim();
  if (!rest) return { ok: false, reason: 'empty' };
  const sp = rest.search(/\s/);
  const name = (sp === -1 ? rest : rest.slice(0, sp)).toLowerCase();
  const arg = sp === -1 ? '' : rest.slice(sp + 1).trim();

  if (name === 'panel') {
    if (!canSimulate(message, cfg)) return denySimulate(message);
    if (message.channel?.send) await message.channel.send(panel.panelPayload());
    return { ok: true, command: 'panel' };
  }

  if (name === 'dm') {
    if (!canSimulate(message, cfg)) return denySimulate(message);
    return runDm(message, arg, prefix);
  }

  const handler = COMMANDS[name];
  if (!handler) return { ok: false, reason: 'unknown' };
  if (name !== 'tools' && name !== 'help' && !canSimulate(message, cfg)) return denySimulate(message);

  const s = settings.get();
  if (!settings.isEnabled(name)) {
    const disabled = {
      content: `Commande \`${prefix}${name}\` désactivée. Active-la avec \`${prefix}panel\`.`,
      allowedMentions: { parse: [] },
    };
    if (message.channel?.send) await message.channel.send(disabled);
    return { ok: false, reason: 'disabled', command: name };
  }

  const data = handler(message, arg, prefix, s);
  if (message.channel?.send) await message.channel.send(data);
  return { ok: true, command: name };
}

module.exports = { run, runDm, payload, fakeCounts, canSimulate, COMMANDS };
