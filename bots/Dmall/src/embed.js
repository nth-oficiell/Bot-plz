const { ButtonStyle } = require('discord.js');
const { button, panel, row, sep, tb, gold, green, red } = require('./ui');

// Panneaux du Multibot (reprise du fichier d'origine, emojis retires).

function config(tokens, msg, count, footer, selected = 0) {
  const botCount = tokens.length > 0 ? `${tokens.length} token(s)` : 'Aucun token ajouté';

  const kind = !msg ? 'Aucun' : msg.kind === 'text' ? 'Message' : msg.kind === 'embed' ? 'Embed' : 'Component V2';
  const preview = !msg
    ? 'Aucun message défini'
    : msg.kind === 'text'
      ? msg.text.replace(/`/g, '').substring(0, 50) || 'Message vide'
      : msg.kind === 'embed'
        ? `${msg.embeds.length} embed(s)${msg.text ? ' + texte' : ''}`
        : `${msg.components.length} composant(s)`;

  return [
    tb('## ***〃 Configuration du MultiDmall***'),
    tb('*Utilisez les boutons ci-dessous pour configurer votre Dmall.*'),
    sep(),
    tb(`**Tokens**\n${botCount}`),
    tb(`**Message** *(${kind})*\n${preview}`),
    tb(`**User IDs**\nTotal : ${count} IDs${selected ? `\n**Serveurs sélectionnés** : ${selected}` : ''}`),
    sep(),
    buttons(),
    tb(`-# ${footer}`),
  ];
}

function configPanel(tokens, msg, count, footer, selected = 0) {
  return [panel(config(tokens, msg, count, footer, selected))];
}

function buttons() {
  return row(
    button('addtokens', 'Ajouter des tokens', ButtonStyle.Primary),
    button('setmessage', 'Définir le message', ButtonStyle.Success),
    button('optionsdm', 'Options de DM', ButtonStyle.Secondary),
    button('startdmall', 'Lancer le DMall', ButtonStyle.Danger),
  );
}

function tokenCheck() {
  return panel([
    tb('## ***〃 Vérification des tokens***'),
    tb("Vérification des tokens auprès de l'API Discord..."),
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
    col,
  );
}

function filePrompt(footer) {
  return panel([
    tb('## ***〃 Ajout par fichier***'),
    tb('〃 Envoyez un fichier `.txt` contenant les tokens des bots dans ce chat (un par ligne, 60 s).'),
    tb(`-# ${footer}`),
  ]);
}

module.exports = { config, configPanel, buttons, tokenCheck, tokenResult, filePrompt };
