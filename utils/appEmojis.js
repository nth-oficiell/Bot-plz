// Copie les emojis d'application du bot racine sur chaque bot client, puis remplace
// les emojis classiques (et les IDs du bot racine) dans les messages envoyés par ce client.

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
    .then(list => [...list.values()])
    .catch(e => { console.error('[emojis] lecture du bot racine :', e.message); sourceList = null; return []; });
  resolveSource(sourceList);
  // Les bots déjà prêts avant le manager attendent cette liste : on lance leur copie maintenant.
  for (const run of [...waiting]) { waiting.delete(run); run(); }
}

function transform(value, maps, key) {
  if (typeof value === 'string') {
    if (key !== 'content' && key !== 'description') return value;
    // Entre accents graves, Discord affiche le code d'un emoji au lieu de l'image : on n'y touche pas.
    return value.split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => {
      if (i % 2) return part;
      let out = part.replace(CUSTOM, (m, a, n, id) => maps.byRootId.get(id)?.text ?? m);
      for (const [char, e] of maps.byChar) out = out.replace(new RegExp(`${char}\uFE0F?`, 'gu'), e.text);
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

async function sync(client, maps) {
  // Sans setSource(), l'attente ne finirait jamais et garderait chaque bot arrêté en mémoire.
  if (!sourceList) return;
  const source = await sourceReady;
  const own = await client.application.emojis.fetch();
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
    if (found) maps.byChar.set(char, found);
  }
}

// À appeler juste après new Client(), avant login().
function attach(client) {
  const maps = { byRootId: new Map(), byChar: new Map() };
  client.emo = rootId => maps.byRootId.get(rootId);
  const request = client.rest.request.bind(client.rest);
  client.rest.request = options => request(
    options.body && (maps.byRootId.size || maps.byChar.size)
      ? { ...options, body: transform(options.body, maps) }
      : options
  );
  let done; const synced = new Promise(r => { done = r; });
  client.once('clientReady', () => {
    const run = () => sync(client, maps).catch(e => console.error('[emojis]', e.message)).finally(done);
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
