// Messages de Multibot : texte simple, embed JSON (Discohook) ou Components V2 JSON.
// Fonctions pures (aucune dependance Discord) : testables hors ligne.

const MAX_TEXT = 2000;
const MAX_EMBEDS = 10;
// Un modal Discord accepte 4000 caracteres maximum.
const MAX_JSON = 4000;
const V2_FLAG = 1 << 15;

const KIND_LABELS = { text: 'Message', embed: 'Embed', component: 'Component V2' };

// Variables du message : {user}, {user.id}, {user.name}, {user.display}, {username}, {display}.
function vars(id, recipient = {}) {
  const uid = String(id || '');
  const username = String(recipient?.username || '');
  const display = String(recipient?.displayName || recipient?.globalName || recipient?.display || username);
  return {
    id: uid,
    user: `<@${uid}>`,
    username: username || 'membre',
    display: display || username || 'membre',
  };
}

// Remplace les variables dans un texte, un embed ou des components (recursif).
// Les valeurs sont passees par des fonctions : un pseudo contenant $& ou $` reste intact.
function fill(value, x) {
  if (typeof value === 'string') {
    return value
      .replace(/\{user\.name\}/gi, () => x.username)
      .replace(/\{user\.display\}/gi, () => x.display)
      .replace(/\{user\.id\}/gi, () => x.id)
      .replace(/\{username\}/gi, () => x.username)
      .replace(/\{display\}/gi, () => x.display)
      .replace(/\{user\}/gi, () => x.user);
  }
  if (Array.isArray(value)) return value.map((item) => fill(item, x));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(value)) out[k] = fill(val, x);
    return out;
  }
  return value;
}

// Exemples preremplis dans les formulaires embed et Component V2 (a modifier, toujours valides).
const EMBED_EXAMPLE = JSON.stringify({
  content: 'Bonjour {user},',
  embeds: [
    {
      title: "Titre de l'embed",
      description: "Écris ton message ici.\n{user} = mention du membre · {user.name} = son pseudo.",
      color: 0x6366F1,
      fields: [
        { name: 'Champ 1', value: 'Texte à changer', inline: false },
        { name: 'Champ 2', value: 'Texte à changer', inline: true },
      ],
      footer: { text: '© Glow Bots' },
    },
  ],
}, null, 2);

const COMPONENT_EXAMPLE = JSON.stringify({
  components: [
    {
      type: 17,
      accent_color: 0x6366F1,
      components: [
        { type: 10, content: "## Titre\nÉcris ton message ici. {user} = mention du membre." },
        { type: 14, divider: true, spacing: 1 },
        { type: 10, content: '-# © Glow Bots' },
      ],
    },
  ],
}, null, 2);

// Extrait le document message d'un panel (ou d'un objet deja au format document).
function docOf(source) {
  const kind = ['text', 'embed', 'component'].includes(source?.kind) ? source.kind : 'text';
  return {
    kind,
    text: typeof source?.text === 'string' ? source.text : '',
    embeds: Array.isArray(source?.embeds) ? source.embeds : [],
    components: Array.isArray(source?.components) ? source.components : [],
  };
}

function valid(doc) {
  const d = docOf(doc);
  if (d.kind === 'text') return d.text.trim().length > 0;
  if (d.kind === 'embed') return d.embeds.length > 0 || d.text.trim().length > 0;
  if (d.kind === 'component') return d.components.length > 0;
  return false;
}

function kindLabel(doc) {
  return KIND_LABELS[docOf(doc).kind] || KIND_LABELS.text;
}

function summary(doc) {
  const d = docOf(doc);
  if (d.kind === 'embed') {
    const n = d.embeds.length;
    return `${n} embed${n > 1 ? 's' : ''}${d.text.trim() ? ' + texte' : ''}`;
  }
  if (d.kind === 'component') {
    const n = d.components.length;
    return `${n} composant${n > 1 ? 's' : ''}`;
  }
  const n = d.text.length;
  return `${n} caractère${n > 1 ? 's' : ''}`;
}

const isEmbedObject = (e) => e && typeof e === 'object' && !Array.isArray(e);
const looksLikeEmbed = (e) => isEmbedObject(e) && ['title', 'description', 'author', 'fields', 'image', 'thumbnail', 'footer', 'color', 'url', 'timestamp'].some((k) => e[k] !== undefined);
const HTTP_URL = /^https?:\/\/\S+$/i;
const COMPONENT_TYPES = new Set([1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 17]);

// Limites Discord courantes d'un embed : detecte les erreurs avant l'envoi.
function validateEmbed(e) {
  if (e.title !== undefined && (typeof e.title !== 'string' || e.title.length > 256)) return "Titre d'embed invalide (texte, 256 caractères max).";
  if (e.description !== undefined && (typeof e.description !== 'string' || e.description.length > 4096)) return "Description d'embed invalide (texte, 4096 caractères max).";
  if (e.url !== undefined && (typeof e.url !== 'string' || !HTTP_URL.test(e.url))) return "URL d'embed invalide (http ou https).";
  if (e.color !== undefined && (!Number.isInteger(e.color) || e.color < 0 || e.color > 0xFFFFFF)) return "Couleur d'embed invalide (nombre entier entre 0 et 16777215).";
  if (e.fields !== undefined) {
    if (!Array.isArray(e.fields) || e.fields.length > 25) return 'Embed invalide (25 champs maximum).';
    for (const f of e.fields) {
      if (!isEmbedObject(f)) return "Champ d'embed invalide.";
      if (typeof f.name !== 'string' || !f.name.trim() || f.name.length > 256) return "Nom de champ d'embed invalide (256 caractères max).";
      if (typeof f.value !== 'string' || !f.value.trim() || f.value.length > 1024) return "Valeur de champ d'embed invalide (1024 caractères max).";
    }
  }
  if (e.footer !== undefined && (!isEmbedObject(e.footer) || (e.footer.text !== undefined && (typeof e.footer.text !== 'string' || e.footer.text.length > 2048)))) {
    return "Pied d'embed invalide (2048 caractères max).";
  }
  if (e.author !== undefined && (!isEmbedObject(e.author) || (e.author.name !== undefined && (typeof e.author.name !== 'string' || e.author.name.length > 256)))) {
    return "Auteur d'embed invalide (256 caractères max).";
  }
  const texts = [e.title, e.description, e.footer?.text, e.author?.name, ...(Array.isArray(e.fields) ? e.fields.flatMap((f) => [f?.name, f?.value]) : [])];
  const total = texts.filter((v) => typeof v === 'string').reduce((n, v) => n + v.length, 0);
  if (total > 6000) return 'Embed trop long (6000 caractères maximum au total).';
  return '';
}

// Types de composants Discord connus (y compris imbriques : boutons, menus, section, conteneur...).
function validateComponent(value, depth = 0) {
  if (depth > 10) return 'Component trop imbriqué.';
  if (Array.isArray(value)) {
    for (const item of value) {
      const err = validateComponent(item, depth + 1);
      if (err) return err;
    }
    return '';
  }
  if (!value || typeof value !== 'object') return '';
  if (value.type !== undefined && (typeof value.type !== 'number' || !COMPONENT_TYPES.has(value.type))) {
    return `Type de composant inconnu (${String(value.type).slice(0, 12)}).`;
  }
  for (const key of ['components', 'accessory', 'items']) {
    if (value[key] !== undefined) {
      const err = validateComponent(value[key], depth + 1);
      if (err) return err;
    }
  }
  return '';
}

// JSON d'embed (Discohook) : { content, embeds: [...] }, un tableau d'embeds ou un embed seul.
function parseEmbed(raw) {
  let data;
  try {
    data = JSON.parse(String(raw ?? '').trim());
  } catch {
    return { error: 'JSON invalide.' };
  }
  if (!data || typeof data !== 'object') return { error: 'Embed vide.' };

  let content = '';
  let embeds = [];
  if (Array.isArray(data)) {
    embeds = data;
  } else if (Array.isArray(data.embeds)) {
    embeds = data.embeds;
    content = typeof data.content === 'string' ? data.content : '';
  } else if (looksLikeEmbed(data)) {
    // Embed seul : un eventuel champ content devient le texte du MP.
    const { content: c, ...embed } = data;
    embeds = [embed];
    content = typeof c === 'string' ? c : '';
  } else if (typeof data.content === 'string') {
    content = data.content;
  }

  if (!embeds.length && !content.trim()) return { error: 'Embed vide : ajoute un embed ou un texte.' };
  if (embeds.length > MAX_EMBEDS) return { error: `Embed invalide (${MAX_EMBEDS} maximum).` };
  if (!embeds.every(isEmbedObject)) return { error: 'Embed invalide.' };
  for (const e of embeds) {
    const err = validateEmbed(e);
    if (err) return { error: err };
  }
  if (content.length > MAX_TEXT) return { error: `Texte trop long (${MAX_TEXT} caractères max).` };
  if (JSON.stringify(embeds).length > MAX_JSON) return { error: 'Embed trop volumineux.' };

  return { doc: { kind: 'embed', text: content, embeds, components: [] } };
}

// JSON Components V2 : { components: [...] }, un tableau ou un composant seul.
function parseComponent(raw) {
  let data;
  try {
    data = JSON.parse(String(raw ?? '').trim());
  } catch {
    return { error: 'JSON invalide.' };
  }
  let comps;
  if (Array.isArray(data)) comps = data;
  else if (data && typeof data === 'object' && Array.isArray(data.components)) comps = data.components;
  else if (data && typeof data === 'object') comps = [data];

  if (!Array.isArray(comps) || !comps.length) return { error: 'Component vide.' };
  if (!comps.every((c) => isEmbedObject(c) && typeof c.type === 'number')) {
    return { error: 'Component invalide (chaque composant doit avoir un "type").' };
  }
  const typeError = validateComponent(comps);
  if (typeError) return { error: typeError };
  if (JSON.stringify(comps).length > MAX_JSON) return { error: 'Component trop volumineux.' };

  return { doc: { kind: 'component', text: '', embeds: [], components: comps } };
}

// Construit le corps du MP (sans allowed_mentions) et indique si la mention du destinataire est utilisee.
function renderMessage(doc, x) {
  const d = docOf(doc);
  let body;
  if (d.kind === 'component') {
    body = { components: fill(d.components, x), flags: V2_FLAG };
  } else {
    body = {};
    const text = d.text ? String(fill(d.text, x)) : '';
    if (text.trim()) {
      let content = text.slice(0, MAX_TEXT);
      // Ne jamais laisser une mention coupee en deux (<@123... sans >) apres troncature.
      const open = content.lastIndexOf('<@');
      if (open !== -1 && content.indexOf('>', open) === -1) content = content.slice(0, open).trimEnd();
      if (content.trim()) body.content = content;
    }
    if (d.kind === 'embed' && d.embeds.length) body.embeds = fill(d.embeds.slice(0, MAX_EMBEDS), x);
  }
  const mention = Boolean(x?.id) && JSON.stringify(body).includes(`<@${x.id}>`);
  return { body, mention };
}

// Textes visibles d'un Component V2 (apercu dans le panel).
function componentPreview(components, maxLines = 4) {
  const out = [];
  const walk = (value, depth = 0) => {
    if (out.length >= maxLines || !value || depth > 10) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (typeof value !== 'object') return;
    if (typeof value.content === 'string' && value.content.trim()) out.push(value.content.trim());
    else if (typeof value.label === 'string' && value.label.trim()) out.push(value.label.trim());
    for (const key of ['components', 'accessory', 'items']) if (value[key]) walk(value[key], depth + 1);
  };
  walk(components);
  return out.slice(0, maxLines);
}

module.exports = {
  MAX_TEXT, MAX_EMBEDS, MAX_JSON, V2_FLAG, KIND_LABELS, EMBED_EXAMPLE, COMPONENT_EXAMPLE,
  vars, fill, docOf, valid, kindLabel, summary, parseEmbed, parseComponent, renderMessage, componentPreview,
};
