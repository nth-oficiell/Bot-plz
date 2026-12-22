const { button, section, panel, row, sep, tb, gold, green, red } = require('./ui');
const { componentPreview } = require('./message');

// Panneaux du Multibot (reprise du fichier d'origine, emojis retires, mise en page soignee).

function clean(value, max = 60) {
  const text = String(value ?? '').replace(/\s+/g, ' ').replace(/[`*_~|>]/g, '').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function messageKind(msg) {
  if (!msg) return 'Aucun';
  if (msg.kind === 'text') return 'Message';
  if (msg.kind === 'embed') return 'Embed';
  return 'Component V2';
}

function messagePreview(msg) {
  if (!msg) return 'Aucun message défini';
  if (msg.kind === 'text') return clean(msg.text, 50) || 'Message vide';
  if (msg.kind === 'embed') {
    const list = Array.isArray(msg.embeds) ? msg.embeds : [];
    const first = list[0] || {};
    const label = clean(first.title || first.description || first.author?.name || first.footer?.text || '', 70);
    return `${list.length} embed(s)${msg.text ? ' + texte' : ''}${label ? `\n-# ${label}` : ''}`;
  }
  const list = Array.isArray(msg.components) ? msg.components : [];
  const first = componentPreview(list, 1)[0] || '';
  const label = clean(first.replace(/^#+\s*/, ''), 70);
  return `${list.length} composant(s)${label ? `\n-# ${label}` : ''}`;
}

function config(tokens, msg, count, footer, selected = 0, opts = {}) {
  const list = Array.isArray(tokens) ? tokens : [];
  const flagged = Array.isArray(opts.flagged) ? opts.flagged.length : 0;
  const botCount = list.length > 0
    ? `\`${list.length}\` token(s)${flagged ? ` · \`${flagged}\` signalé(s) spam` : ''}`
    : 'Aucun token ajouté';
  const kind = messageKind(msg);
  const preview = messagePreview(msg);

  const missing = [];
  if (!list.length) missing.push('tokens');
  else if (flagged >= list.length) missing.push('bots signalés spam');
  if (!msg) missing.push('message');
  if (!count) missing.push('membres');
  const status = missing.length ? `À compléter : ${missing.join(' · ')}` : 'Prêt à lancer';

  const header = section(
    '## ***〃 Configuration du MultiDmall***\n*Utilisez les boutons ci-dessous pour configurer votre Dmall.*',
    opts.avatar,
  );

  return [
    header,
    sep(),
    tb(`**Tokens**\n${botCount}`),
    sep(),
    tb(`**Message** *(${kind})*\n${preview}`),
    sep(),
    tb(`**User IDs**\nTotal : ${count} IDs${selected ? `\n**Serveurs sélectionnés** : ${selected}` : ''}`),
    sep(),
    tb(`**État**\n\`${status}\``),
    sep(),
    buttons(flagged),
    tb(`-# ${footer}`),
  ];
}

function configPanel(tokens, msg, count, footer, selected = 0, opts = {}) {
  return [panel(config(tokens, msg, count, footer, selected, opts))];
}

// Tous les boutons du panneau sont gris (ButtonStyle.Secondary, style par defaut de button()).
// Le bouton « Bots signalés » n'apparait que si un bot emetteur est signale spam.
function buttons(flagged = 0) {
  const list = [
    button('addtokens', 'Ajouter des tokens'),
    button('setmessage', 'Définir le message'),
    button('optionsdm', 'Options de DM'),
  ];
  if (flagged > 0) list.push(button('flaggedbots', `Bots signalés (${flagged})`));
  list.push(button('startdmall', 'Lancer le DMall'));
  return row(...list);
}

function tokenCheck(footer = '') {
  const blocks = [
    tb('## ***〃 Vérification des tokens***'),
    sep(),
    tb("Vérification des tokens auprès de l'API Discord..."),
  ];
  if (footer) blocks.push(sep(), tb(`-# ${footer}`));
  return panel(blocks, gold);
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
      sep(),
      tb(`**Taux de réussite** : \`${rate}%\`\n**Total analysé** : \`${sum}\`\n**Tokens enregistrés** : \`${total}\``),
      sep(),
      tb(`-# ${footer}`),
    ],
    col,
  );
}

// Panneau de notification (succes, erreur, info) au meme style que les autres panneaux.
function notice(title, body, footer, col = green) {
  const blocks = [tb(`## ${title}`)];
  if (body) blocks.push(sep(), tb(String(body)));
  if (footer) blocks.push(sep(), tb(`-# ${footer}`));
  return panel(blocks, col);
}

module.exports = {
  config, configPanel, buttons, tokenCheck, tokenResult, notice,
  messageKind, messagePreview,
};
