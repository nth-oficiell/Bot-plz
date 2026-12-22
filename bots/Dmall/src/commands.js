const { ChannelType, PermissionFlagsBits } = require('discord.js');
const botconfig = require('./botconfig');
const senders = require('./senders');
const panel = require('./panel');
const prefixes = require('./prefixes');
const embed = require('./embed');
const ui = require('./ui');

// Commandes du Multibot reprises du fichier d'origine (remaders-multibot-js), sans emoji.
// Deja gerees ailleurs : dmall (panel.openPanel), stop, reset, dm (messageCreate), mybot et op (slash).
const FOOTER = panel.FOOTER;
const SUPPORT_URL = 'https://discord.gg/aHF89FbYR3';
const TUTORIAL_URL =
  'https://cdn.discordapp.com/attachments/1317508338820452384/1317838450522718228/VID_20241215_135831_477.mp4';

function clean(value, max = 60) {
  const text = String(value ?? '').replace(/\s+/g, ' ').replace(/[`*_~|>]/g, '').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Panneau public (reponse au message de commande).
function sendPanel(message, blocks, col = ui.accent) {
  return message
    .reply({ components: [ui.panel(blocks, col)], flags: ui.flags_v2, allowedMentions: { parse: [] } })
    .catch(() => {});
}

function noticeReply(message, title, body, col = ui.green) {
  return message
    .reply({ components: [embed.notice(title, body, FOOTER, col)], flags: ui.flags_v2, allowedMentions: { parse: [] } })
    .catch(() => {});
}

function formatUptime(sec) {
  const total = Math.floor(Number(sec) || 0);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${d}j ${h}h ${m}m ${s}s`;
}

// ----- Commandes -----

async function help(message, _args, _client, prefix) {
  const p = prefix;
  const blocks = [
    ui.tb('## Commandes disponibles'),
    ui.tb(
      `**\`${p}dmall\`** : ouvre la configuration du DMall.\n` +
        `**\`${p}help\`** : affiche cette liste.\n` +
        `**\`${p}setup\`** : crée la catégorie et les salons d'explication.\n` +
        `**\`${p}tutoriel\`** : envoie le tutoriel vidéo.\n` +
        `**\`${p}msg\`** : liste les variables utilisables.\n` +
        `**\`${p}embed\`** : explique les embeds / components JSON.\n` +
        `**\`${p}ping\`** : affiche la latence et l'état du bot.\n` +
        `**\`${p}sessions\`** : liste les bots connectés.\n` +
        `**\`${p}stop\`** : arrête le DMall en cours.\n` +
        `**\`${p}reset\`** : réinitialise la configuration en cours.\n` +
        `**\`${p}prefix <nouveau>\`** : change le préfixe du serveur.\n` +
        `**\`${p}prefix reset\`** : remet le préfixe par défaut.\n` +
        `**\`${p}dm on\`** / **\`${p}dm off\`** : accepte ou refuse les messages privés.\n` +
        `**\`${p}vouch\`** : envoie un avis / support.`
    ),
    ui.sep(),
    ui.row(ui.link(SUPPORT_URL, 'Support')),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks);
}

async function setup(message, _args, client, prefix) {
  if (!message.member?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return noticeReply(message, 'Permission requise', "Vous n'avez pas la permission de faire cela ! (Gérer le serveur)", ui.red);
  }
  const categoryName = clean(client?.user?.username || 'Multibot', 80) || 'Multibot';
  try {
    const existing = message.guild.channels.cache.find(
      (c) => c.type === ChannelType.GuildCategory && c.name === categoryName
    );
    if (existing) {
      return noticeReply(message, 'Setup déjà fait', 'La catégorie de setup existe déjà sur ce serveur.', ui.gold);
    }

    const category = await message.guild.channels.create({ name: categoryName, type: ChannelType.GuildCategory });
    const stepsChannel = await message.guild.channels.create({
      name: 'steps',
      type: ChannelType.GuildText,
      parent: category.id,
    });
    const dmallChannel = await message.guild.channels.create({
      name: 'dmall',
      type: ChannelType.GuildText,
      parent: category.id,
    });

    const stepsPanel = [
      ui.tb('## Étapes pour lancer un DMall'),
      ui.tb(
        '- **1. Ajouter des tokens :**\n  - Clique sur **Ajouter des tokens**\n  - Choisis la méthode d\'ajout (formulaire ou fichier `.txt`)\n\n' +
          '- **2. Définir le message :**\n  - Clique sur **Définir le message**\n  - Choisis texte, embed ou component V2\n\n' +
          '- **3. Options de DM :**\n  - Clique sur **Options de DM**\n  - Choisis les bots, les serveurs et le type de membres (en ligne / tous)\n\n' +
          '- **4. Lancer le DMall :**\n  - Clique sur **Lancer le DMall**\n  - Le panneau de progression se met à jour en direct\n\n' +
          "*Maintenant, il ne reste plus qu'à patienter.*"
      ),
      ui.tb(`-# ${FOOTER}`),
    ];

    const tipsPanel = [
      ui.tb('## Conseil pour un DMall optimal'),
      ui.tb(
        "Il est conseillé d'utiliser plusieurs bots (3 bots ou plus) et de respecter les délais pour éviter les limites de débit et rendre votre DMall plus rapide."
      ),
      ui.sep(),
      ui.row(ui.link(SUPPORT_URL, 'Support')),
      ui.tb(`-# ${FOOTER}`),
    ];

    const dmallPanel = [
      ui.tb("## Merci d'avoir utilisé le MultiBot"),
      ui.tb(
        `Tapez **${prefix}dmall** ici pour configurer et lancer votre DMall.\nTapez **${prefix}help** pour voir toutes les commandes.`
      ),
      ui.sep(),
      ui.row(ui.link(SUPPORT_URL, 'Support')),
      ui.tb(`-# ${FOOTER}`),
    ];

    const send = (channel, blocks, col) =>
      channel.send({ components: [ui.panel(blocks, col)], flags: ui.flags_v2, allowedMentions: { parse: [] } });

    await send(stepsChannel, stepsPanel, ui.gold);
    await send(stepsChannel, tipsPanel, ui.accent);
    await send(dmallChannel, dmallPanel, ui.green);

    return noticeReply(
      message,
      'Setup terminé avec succès !',
      `Catégorie **${categoryName}** créée avec les salons \`steps\` et \`dmall\`.`,
      ui.green
    );
  } catch (err) {
    console.error('[dmall] setup :', err.message);
    return noticeReply(message, 'Erreur setup', err.message, ui.red);
  }
}

async function tutoriel(message) {
  const blocks = [
    ui.tb('## Tutoriel'),
    ui.tb('Voici le tutoriel : clique sur le bouton pour le regarder.'),
    ui.row(ui.link(TUTORIAL_URL, 'Regarder le tutoriel'), ui.link(SUPPORT_URL, 'Support')),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks);
}

async function msg(message) {
  const blocks = [
    ui.tb('## Variables utilisables'),
    ui.tb(
      'Elles sont remplacées automatiquement dans ton **message**, ton **embed** et tes **components** — partout, titres, descriptions et URLs compris.'
    ),
    ui.sep(),
    ui.tb('**`{user}`** — mention du destinataire → `<@123456789>`'),
    ui.tb('**`{user.id}`** — ID Discord du destinataire → `123456789`'),
    ui.tb('**`{user.name}`** — pseudo du destinataire → `swift_panda`'),
    ui.tb('**`{user.display}`** — nom affiché → `swift panda`'),
    ui.tb('**`{username}`** — pseudo du destinataire (sans mention)'),
    ui.tb('**`{display}`** — nom affiché (sans mention)'),
    ui.sep(),
    ui.tb('**Exemple**'),
    ui.tb('`Salut {user}, ton pseudo est {user.name} !`'),
    ui.tb('-# Les majuscules ne changent rien : `{USER}` et `{User.Name}` marchent aussi.'),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks);
}

async function embedCommand(message, _args, _client, prefix) {
  const embedEx =
    '```json\n{\n  "content": null,\n  "embeds": [\n    {\n      "title": "Titre",\n      "description": "Description avec [lien](https://discohook.org/)",\n      "color": 5814783\n    }\n  ]\n}\n```';
  const compEx =
    '```json\n{\n  "components": [\n    {\n      "type": 17,\n      "accent_color": 16766720,\n      "components": [\n        { "type": 10, "content": "## Titre" },\n        { "type": 14, "divider": true, "spacing": 1 },\n        {\n          "type": 1,\n          "components": [\n            { "type": 2, "style": 5, "label": "Lien", "url": "https://discohook.app/" }\n          ]\n        }\n      ]\n    }\n  ]\n}\n```';

  const blocks = [
    ui.tb('## Créer un Embed / Component'),
    ui.tb(
      'Dans **Définir le message**, tu as 3 boutons : **Message**, **Embed**, **Component**. Colle le JSON complet (celui exporté par Discohook) dans le formulaire.'
    ),
    ui.sep(),
    ui.tb('**Embed** — JSON classique'),
    ui.tb(embedEx),
    ui.sep(),
    ui.tb('**Component (V2)** — JSON Components V2'),
    ui.tb(compEx),
    ui.sep(),
    ui.tb(
      "**Règles**\n- Texte + embed : dans le même message (10 embeds max)\n- Component (V2) : on ne peut pas envoyer de texte ni d'embed avec"
    ),
    ui.tb(`Les variables (\`${prefix}msg\`) sont remplacées partout dans le JSON, titres et URLs compris.`),
    ui.sep(),
    ui.row(
      ui.link('https://discohook.org/', 'Discohook - embeds'),
      ui.link('https://discohook.app/', 'Discohook - components V2')
    ),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks);
}

async function ping(message, _args, client) {
  await senders.ensureLoaded().catch(() => {});
  const connected = senders.list(message.author.id).filter((b) => b.state === 'online').length;
  const mem = process.memoryUsage();
  const wsPing = Number.isFinite(client?.ws?.ping) ? client.ws.ping : 0;
  const blocks = [
    ui.tb('## État du bot'),
    ui.tb(
      `**Latence API** : \`${wsPing} ms\`\n` +
        `**Uptime** : \`${formatUptime(process.uptime())}\`\n` +
        `**Bots connectés** : \`${connected}\`\n` +
        `**Mémoire** : \`${(mem.rss / 1024 / 1024).toFixed(1)} Mo\`\n` +
        `**DMall en cours (vous)** : \`${panel.isRunning(message.author.id) ? 'oui' : 'non'}\``
    ),
    ui.sep(),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks, ui.green);
}

async function sessions(message) {
  await senders.ensureLoaded().catch(() => {});
  const list = senders.onlineSenders(message.author.id).filter((s) => s.client);
  const flagged = senders.flaggedList(message.author.id);
  const flaggedNote = flagged.length
    ? `\n**Signalés spam (désactivés)** : \`${flagged.length}\` — ${flagged
        .slice(0, 5)
        .map((f) => `${clean(f.name || 'bot', 30)} (${clean(f.reason || 'signalé comme spam', 50)})`)
        .join(' · ')}${flagged.length > 5 ? ` +${flagged.length - 5}` : ''}`
    : '';
  if (!list.length) {
    return sendPanel(
      message,
      [ui.tb('## Sessions'), ui.tb('Aucun bot connecté pour le moment.' + flaggedNote), ui.sep(), ui.tb(`-# ${FOOTER}`)],
      ui.gold
    );
  }
  const lines = list
    .slice(0, 20)
    .map((b) => {
      const wsPing = Number.isFinite(b.client?.ws?.ping) ? b.client.ws.ping : -1;
      return `**${clean(b.name || 'bot', 40)}** — \`${b.client?.user?.id ?? '?'}\` · \`${wsPing >= 0 ? `${wsPing} ms` : 'ping inconnu'}\``;
    })
    .join('\n');
  const blocks = [
    ui.tb(`## Sessions (${list.length})`),
    ui.tb(lines + (list.length > 20 ? `\n-# … et ${list.length - 20} autre(s)` : '') + flaggedNote),
    ui.sep(),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks, flagged.length ? ui.gold : ui.green);
}

async function prefixCommand(message, args, _client, prefix) {
  if (!message.member?.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return noticeReply(message, 'Permission requise', "Vous n'avez pas la permission de faire cela ! (Gérer le serveur)", ui.red);
  }
  const gid = message.guild.id;
  const def = botconfig.get().prefix;
  if (String(args[0] || '').toLowerCase() === 'reset') {
    prefixes.reset(gid);
    return noticeReply(message, 'Préfixe réinitialisé', `Le préfixe du serveur est de nouveau \`${def}\`.`, ui.green);
  }
  const next = args[0];
  if (!next || next.length > prefixes.MAX_PREFIX) {
    return noticeReply(
      message,
      'Préfixe',
      `Préfixe actuel : \`${prefix}\`\nUsage : \`${prefix}prefix <1 à ${prefixes.MAX_PREFIX} caractères>\` ou \`${prefix}prefix reset\`.`,
      ui.gold
    );
  }
  const saved = prefixes.set(gid, next);
  if (!saved) {
    return noticeReply(message, 'Préfixe refusé', 'Le préfixe doit faire entre 1 et 5 caractères, sans espace.', ui.red);
  }
  return noticeReply(message, 'Préfixe modifié', `Le préfixe du serveur est maintenant \`${saved}\`.`, ui.green);
}

async function vouch(message) {
  const blocks = [
    ui.tb('## Vouch / Support'),
    ui.tb("Merci d'utiliser **Glow Bots Multibot** ! Un avis, une question ou un bug ? Rejoins le serveur support."),
    ui.sep(),
    ui.row(ui.link(SUPPORT_URL, 'Rejoindre le support')),
    ui.tb(`-# ${FOOTER}`),
  ];
  return sendPanel(message, blocks);
}

const LIST = {
  help,
  setup,
  tutoriel,
  msg,
  embed: embedCommand,
  ping,
  sessions,
  prefix: prefixCommand,
  vouch,
};

// Execute une commande du Multibot ; retourne false si le nom est inconnu.
async function handle(message, name, args, client, prefix) {
  const fn = LIST[String(name || '').toLowerCase()];
  if (!fn) return false;
  await fn(message, Array.isArray(args) ? args : [], client, prefix);
  return true;
}

module.exports = { handle, SUPPORT_URL, TUTORIAL_URL };
