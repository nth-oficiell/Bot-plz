const { ButtonStyle } = require('discord.js');
const { button, link, panel, row, sep, tb, gold, green, red } = require('./ui');

// Panneaux du Multibot : repris tels quels du fichier d'origine (remaders-multibot-js), emojis retires.

function config(tokens, msg, count, footer, selected = 0, opts = {}) {
  const list = Array.isArray(tokens) ? tokens : [];
  const flagged = Number(opts.flagged) || 0;
  const botCount = list.length > 0
    ? `${list.length} token(s)${flagged ? ` · ${flagged} signalé(s) spam` : ''}`
    : 'Aucun token ajouté';

  const kind = !msg ? 'Aucun' : msg.kind === 'text' ? 'Message' : msg.kind === 'embed' ? 'Embed' : 'Component V2';
  const preview = !msg
    ? 'Aucun message défini'
    : msg.kind === 'text'
      ? String(msg.text || '').replace(/`/g, '').substring(0, 50) || 'Message vide'
      : msg.kind === 'embed'
        ? `${(msg.embeds || []).length} embed(s)${msg.text ? ' + texte' : ''}`
        : `${(msg.components || []).length} composant(s)`;

  return [
    tb('## ***〃 Configuration du MultiDmall***'),
    tb('*Utilisez les boutons ci-dessous pour configurer votre Dmall.*'),
    sep(),
    tb(`**Tokens**\n${botCount}`),
    tb(`**Message** *(${kind})*\n${preview}`),
    tb(`**User IDs**\nTotal : ${count} IDs${selected ? `\n**Serveurs sélectionnés** : ${selected}` : ''}`),
    sep(),
    buttons(flagged),
    tb(`-# ${footer}`),
  ];
}

function configPanel(tokens, msg, count, footer, selected = 0, opts = {}) {
  return [panel(config(tokens, msg, count, footer, selected, opts))];
}

function buttons(flagged = 0) {
  const list = [
    button('addtokens', 'Ajouter des tokens', ButtonStyle.Primary),
    button('setmessage', 'Définir le message', ButtonStyle.Success),
    button('optionsdm', 'Options de DM', ButtonStyle.Secondary),
  ];
  if (flagged > 0) list.push(button('flaggedbots', `Bots signalés (${flagged})`, ButtonStyle.Secondary));
  list.push(button('startdmall', 'Lancer le DMall', ButtonStyle.Danger));
  return row(...list);
}

function tokenCheck() {
  return panel([
    tb('## ***〃 Vérification des tokens***'),
    tb("*Vérification des tokens auprès de l'API Discord...*"),
  ]);
}

function tokenResult(valid, invalid, total, footer) {
  const sum = valid + invalid;
  const rate = sum > 0 ? Math.round((valid / sum) * 100) : 0;
  const col = valid === 0 ? red : invalid === 0 ? green : gold;

  return panel(
    [
      tb('## ***〃 Vérification des tokens Terminée***'),
      sep(),
      tb(`**Tokens Valides** : \`${valid}\`\n**Tokens Invalides** : \`${invalid}\``),
      tb(`**Taux de réussite** : \`${rate}%\`\n**Total analysé** : \`${sum}\`\n**Tokens enregistrés** : \`${total}\``),
      sep(),
      tb(`-# ${footer}`),
    ],
    col
  );
}

function filePrompt(footer) {
  return panel([
    tb('## ***〃 Ajout par fichier***'),
    tb('Envoyez un fichier `.txt` contenant les tokens des bots dans ce chat (un par ligne, 60 s).'),
    tb(`-# ${footer}`),
  ]);
}

function helpPanel(config, prefix) {
  const p = prefix;
  return panel([
    tb('## ***Commandes Disponibles***'),
    tb(
      `**\`${p}dmall\`** : Ouvre la configuration du DMall.\n` +
        `**\`${p}help\`** : Affiche cette liste.\n` +
        `**\`${p}setup\`** : Crée la catégorie et les salons d'explication.\n` +
        `**\`${p}tutoriel\`** : Envoie le tutoriel vidéo.\n` +
        `**\`${p}msg\`** : Liste les variables utilisables.\n` +
        `**\`${p}embed\`** : Explique les embeds / components JSON.\n` +
        `**\`${p}ping\`** : Affiche la latence et l'état du bot.\n` +
        `**\`${p}sessions\`** : Liste les bots connectés.\n` +
        `**\`${p}stop\`** : Arrête le DMall en cours.\n` +
        `**\`${p}reset\`** : Réinitialise la configuration en cours.\n` +
        `**\`${p}prefix <nouveau>\`** : Change le préfixe du serveur.\n` +
        `**\`${p}vouch\`** : Envoie un avis / support.`
    ),
    sep(),
    row(link(config.support, 'Support')),
    tb(`-# ${config.footer}`),
  ]);
}

module.exports = { config, configPanel, buttons, tokenCheck, tokenResult, filePrompt, helpPanel };
