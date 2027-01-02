// Copie les emojis d'application du bot racine sur chaque bot client, puis remplace
// les emojis classiques (et les IDs du bot racine) dans les messages envoyés par ce client.
// C'est aussi ici que chaque message reçoit ses icônes (utils/decor.js) juste avant de partir.
const decor = require('./decor');
const { BLOCKED } = require('./botsettings');

// Emoji classique -> noms possibles sur le Developer Portal du bot racine (le premier trouvé gagne).
const MAP = {
  '📜': ['silverscrollicon'],
  '📝': ['silverscrollicon'],
  '🟢': ['toggleon'],
  '⚫': ['toggleoff'],
  '🚫': ['toggleoff'],
  '🌙': ['blurplesparklesicon'],
  '⛔': ['donotdisturb', 'toggleoff'],
  '📨': ['silverenvelopeicon'],
  '💌': ['silverenvelopeicon'],
  '🔗': ['silverlinkchainicon'],
  '🗑': ['trash', 'delete'],
  '💥': ['trash', 'delete'],
  '⚙': ['silversettingsgearicon', 'blurplesettingsgearicon'],
  '✏': ['blurplesettingsgearicon'],
  '🖼': ['blurplepuzzlepieceicon'],
  '🛒': ['polishedchromeshoppingcart'],
  '✅': ['success', 'succès', 'blurplecheckmarkshieldicon'],
  '🔓': ['success', 'succès'],
  '🤝': ['success', 'succès'],
  '❌': ['blurplecodebracketsicon'],
  '⚠': ['blurplewarningtriangleicon'],
  '🎁': ['silvergiftboxicon'],
  '🏆': ['silvertrophyicon'],
  '🏁': ['silvertrophyicon'],
  '🎉': ['silversparklesicon'],
  '✨': ['silversparklesicon'],
  '🎯': ['silverlightningbolticon'],
  '📋': ['silverclipboardicon'],
  '👤': ['silvereyeicon'],
  '👥': ['silvereyeicon'],
  '🎙': ['silvermicrophoneicon'],
  '🔊': ['silverheadseticon'],
  '🌍': ['silvercompassicon'],
  '👑': ['silvercrownicon'],
  '⏰': ['autorenew'],
  '🙋': ['autorenew'],
  '🚪': ['silverrightarrowicon'],
  '👢': ['silverrightarrowicon'],
};

const CUSTOM = /<(a?):(\w{2,32}):(\d{17,20})>/g;
const strip = s => String(s).replace(/\uFE0F/g, '');
// Les noms du portail commencent souvent par des chiffres (ex. 761536silvertrophyicon).
const bare = name => name.replace(/^\d+/, '');

let resolveSource;
const sourceReady = new Promise(r => { resolveSource = r; });
let sourceList = null;
const waiting = new Set();

// Appelé une fois par le bot racine quand il est connecté.
function setSource(rootClient) {
  sourceList ??= rootClient.application.emojis.fetch()
    .then(list => [...list.values()].filter(e => !e.name.startsWith(decor.PREFIX))) // ces icônes-là, chaque bot les ajoute lui-même
    .catch(e => { console.error('[emojis] lecture du bot racine :', e.message); sourceList = null; return []; });
  resolveSource(sourceList);
  // Les bots déjà prêts avant le manager attendent cette liste : on lance leur copie maintenant.
  for (const run of [...waiting]) { waiting.delete(run); run(); }
}

// Un seul motif pour tous les emojis classiques. Un emoji composé (🐕‍🦺, 👋🏽) reste entier.
function classic(maps) {
  if (maps.count !== maps.byChar.size) { maps.count = maps.byChar.size; maps.pattern = new RegExp(`(?<!\\u200D)(${[...maps.byChar.keys()].join('|')})\\uFE0F?(?![\\u200D\\u{1F3FB}-\\u{1F3FF}])`, 'gu'); }
  return maps.pattern;
}

function transform(value, maps, key) {
  if (typeof value === 'string') {
    if (key !== 'content' && key !== 'description') return value;
    // Entre accents graves, Discord affiche le code d'un emoji au lieu de l'image : on n'y touche pas.
    return value.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => {
      if (i % 2) return part;
      let out = part.replace(CUSTOM, (m, a, n, id) => maps.byRootId.get(id)?.text ?? m);
      if (maps.byChar.size) out = out.replace(classic(maps), (m, char) => maps.byChar.get(char)?.text ?? m);
      return out;
    }).join('');
  }
  if (Array.isArray(value)) return value.map(v => transform(v, maps, key));
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
  if (key === 'emoji') {
    const e = value.id ? maps.byRootId.get(value.id) : maps.byChar.get(strip(value.name));
    return e ? { id: e.id, name: e.name, animated: e.animated } : value;
  }
  // Les descriptions d'options de menu n'affichent pas les emojis personnalisés.
  const isOption = 'label' in value && 'value' in value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, isOption && k === 'description' ? v : transform(v, maps, k)]));
}

const entryOf = e => ({ id: e.id, name: e.name, animated: !!e.animated, text: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` });

async function sync(client, maps, list) {
  // Sans setSource(), l'attente ne finirait jamais et garderait chaque bot arrêté en mémoire.
  if (!sourceList) return;
  const source = await sourceReady;
  const own = await list;
  const byName = new Map();
  for (const src of source) {
    try {
      const copy = own.find(e => e.name === src.name)
        ?? await client.application.emojis.create({ name: src.name, attachment: src.imageURL() });
      const entry = entryOf(copy);
      maps.byRootId.set(src.id, entry);
      byName.set(bare(src.name), entry);
    } catch (e) {
      console.error(`[emojis] ${client.user.tag} : ${src.name} :`, e.message);
    }
  }
  for (const [char, names] of Object.entries(MAP)) {
    const found = names.map(n => byName.get(n)).find(Boolean);
    if (found && !maps.byChar.get(char)?.name.startsWith(decor.PREFIX)) maps.byChar.set(char, found);
  }
}

// À appeler juste après new Client(), avant login(). `product` : le bot vendu, vide pour le manager.
function attach(client, product) {
  const maps = { byRootId: new Map(), byChar: new Map() };
  client.emo = rootId => maps.byRootId.get(rootId);
  const icons = BLOCKED.has(product) ? null : decor.attach(client, product, maps.byChar);
  const request = client.rest.request.bind(client.rest);
  client.rest.request = options => {
    if (!options.body) return request(options);
    const body = maps.byRootId.size || maps.byChar.size ? transform(options.body, maps) : options.body;
    let full = body;
    try { full = icons ? icons.apply(options.fullRoute, body) : body; } catch (e) { console.error('[decor]', e); }
    const sent = request(full === options.body ? options : { ...options, body: full });
    // Discord refuse un emoji supprimé ou un texte trop long : le message repart sans les icônes.
    return full === body ? sent : sent.catch(e => {
      if (e?.status !== 400 && e?.code !== 50035) throw e;
      icons.refresh();
      return request({ ...options, body });
    });
  };
  let done; const synced = new Promise(r => { done = r; });
  client.once('clientReady', () => {
    const own = client.application.emojis.fetch();
    own.then(list => icons?.ready(list)).catch(e => console.error('[decor]', e.message));
    const run = () => sync(client, maps, own).catch(e => console.error('[emojis]', e.message)).finally(done);
    // Le manager se connecte en même temps que les bots : sans sa liste, on attend setSource() au lieu de sauter la copie.
    if (sourceList) run(); else waiting.add(run);
  });
  // Emojis demandés par un bot pour ses textes ({ id, name }) : copiés sur son application, puis remplacés dans ses messages.
  client.copyEmojis = async list => {
    await synced;
    const own = await client.application.emojis.fetch();
    for (const src of list) {
      if (maps.byRootId.has(src.id)) continue;
      try {
        const copy = own.find(e => e.id === src.id || e.name === src.name)
          ?? await client.application.emojis.create({ name: src.name, attachment: `https://cdn.discordapp.com/emojis/${src.id}.png` });
        maps.byRootId.set(src.id, entryOf(copy));
      } catch (e) { console.error(`[emojis] ${client.user.tag} : ${src.name} :`, e.message); }
    }
  };
}

module.exports = { setSource, attach, transform };
