// Bot Raid (simulation) : aucune action réelle n'est effectuée sur le serveur.
// Les commandes envoient seulement des messages dans le salon où elles sont tapées.
// Aucun ban, kick, MP, rôle, salon, webhook ou nom de serveur n'est modifié.
const { PermissionFlagsBits } = require('discord.js');
const botconfig = require('./botconfig');

const NOTE = "Aucune action réelle : rien n'a été supprimé, créé, banni ou envoyé.";
const SIM_CHANNELS = 25;
const SIM_MESSAGES = 40;

function payload(title, lines) {
  const body = lines && lines.length ? lines.map(l => `> ${l}`).join('\n') + '\n>\n' : '';
  return {
    content: `💥 **SIMULATION** · \`${title}\`\n${body}> *${NOTE}*`,
    allowedMentions: { parse: [] },
  };
}

function fakeCounts(guild) {
  const members = Math.max(0, Number(guild?.memberCount ?? guild?.members?.cache?.size ?? 0) || 0);
  const channels = Math.max(0, Number(guild?.channels?.cache?.size ?? 0) || 0);
  const roles = Math.max(0, Number(guild?.roles?.cache?.size ?? 0) || 0);
  return { members, channels, roles };
}

const clean = (text, max = 80) => String(text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

const toolsPanel = (prefix) => payload(`${prefix}tools`, [
  `🛠️ \`${prefix}tools\` — affiche ce panneau`,
  `🚀 \`${prefix}raid [message]\` — crée ${SIM_CHANNELS} salons puis spam (faux)`,
  `💣 \`${prefix}nuke\` — supprime et recrée les salons, puis spam (faux)`,
  `💬 \`${prefix}spam [message]\` — ${SIM_MESSAGES} messages dans chaque salon (faux)`,
  `🔨 \`${prefix}banall\` — bannit tous les membres (faux)`,
  `👢 \`${prefix}kickall\` — expulse tous les membres (faux)`,
  `📨 \`${prefix}dmall [message]\` — message privé à tous les membres (faux)`,
  `🗑️ \`${prefix}delroles\` — supprime tous les rôles (faux)`,
  `✏️ \`${prefix}servername <nom>\` — change le nom du serveur (faux)`,
  `🏷️ \`${prefix}massnick <pseudo>\` — change le pseudo des membres (faux)`,
]);

const COMMANDS = {
  tools: (message, arg, prefix) => toolsPanel(prefix),
  help: (message, arg, prefix) => toolsPanel(prefix),

  raid: (message, arg) => {
    const { channels, members } = fakeCounts(message.guild);
    const nom = clean(arg) || 'Serveur Raidé';
    return payload('raid', [
      `🗑️ ${channels} salons existants supprimés (faux)`,
      `🛠️ ${SIM_CHANNELS} salons \`raid-xxxx\` créés (faux)`,
      `💬 ${SIM_MESSAGES} messages par salon envoyés (faux)`,
      `🔨 ${members} membres bannis (faux)`,
      `📛 Nom du serveur : « ${nom} » (faux)`,
    ]);
  },

  nuke: (message) => {
    const { channels, members, roles } = fakeCounts(message.guild);
    return payload('nuke', [
      `🗑️ ${channels} salons supprimés (faux)`,
      `🛠️ ${SIM_CHANNELS} salons \`raid-xxxx\` recréés (faux)`,
      `💬 ${SIM_MESSAGES} messages par salon envoyés (faux)`,
      `🗑️ ${roles} rôles supprimés (faux)`,
      `🔨 ${members} membres bannis (faux)`,
    ]);
  },

  spam: (message, arg) => {
    const { channels } = fakeCounts(message.guild);
    const texte = clean(arg) || 'Serveur raid';
    return payload('spam', [
      `💬 ${SIM_MESSAGES} messages envoyés dans chacun des ${channels} salons (faux)`,
      `📝 Message : « ${texte} » (faux)`,
    ]);
  },

  banall: (message) => {
    const { members } = fakeCounts(message.guild);
    return payload('banall', [`🔨 ${members} membres bannis (faux)`]);
  },

  kickall: (message) => {
    const { members } = fakeCounts(message.guild);
    return payload('kickall', [`👢 ${members} membres expulsés (faux)`]);
  },

  dmall: (message, arg) => {
    const { members } = fakeCounts(message.guild);
    const texte = clean(arg) || 'Serveur raid';
    return payload('dmall', [
      `📨 ${members} messages privés envoyés (faux)`,
      `📝 Message : « ${texte} » (faux)`,
    ]);
  },

  delroles: (message) => {
    const { roles } = fakeCounts(message.guild);
    return payload('delroles', [`🗑️ ${roles} rôles supprimés (faux)`]);
  },

  servername: (message, arg) => {
    const nom = clean(arg) || 'Serveur Raidé';
    return payload('servername', [`✏️ Nom du serveur changé en « ${nom} » (faux)`]);
  },

  massnick: (message, arg) => {
    const { members } = fakeCounts(message.guild);
    const pseudo = clean(arg) || 'raide';
    return payload('massnick', [`🏷️ ${members} pseudos changés en « ${pseudo} » (faux)`]);
  },
};
COMMANDS.destroy = COMMANDS.nuke;

// Les commandes de simulation sont reservees a qui peut gerer le serveur (ou au proprietaire du bot).
function canSimulate(message, cfg) {
  if (cfg.ownerId && message.author?.id === cfg.ownerId) return true;
  const perms = message.member?.permissions;
  return Boolean(perms?.has?.(PermissionFlagsBits.ManageGuild));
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
  const handler = COMMANDS[name];
  if (!handler) return { ok: false, reason: 'unknown' };

  if (name !== 'tools' && name !== 'help' && !canSimulate(message, cfg)) {
    const denied = { content: 'Permission requise : **Gérer le serveur** (ou Administrateur).', allowedMentions: { parse: [] } };
    if (message.channel?.send) await message.channel.send(denied).catch(() => {});
    return { ok: false, reason: 'permission' };
  }

  const data = handler(message, arg, prefix);
  if (message.channel?.send) await message.channel.send(data);
  return { ok: true, command: name };
}

module.exports = { run, payload, fakeCounts, canSimulate, SIM_CHANNELS, SIM_MESSAGES, COMMANDS };
