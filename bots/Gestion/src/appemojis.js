// Emojis du pack : ajoutés automatiquement à l'application du bot, puis utilisés
// à la place des emojis classiques dans les messages et les boutons.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'assets', 'emojis');

// fichier du pack -> emojis classiques remplacés
const MAP = {
  whitetick: ['✅'],
  ban: ['❌', '⛔', '🚫'],
  giveaway: ['🎉', '🎊'],
  edit: ['✏️'],
  warning: ['⚠️', '❗'],
  question: ['❓'],
  locked: ['🔒'],
  unlocked: ['🔓'],
  bell: ['🔔'],
  mail: ['📩', '📨', '✉️'],
  ticket: ['🎫', '🎟️'],
  'staff-wrench': ['🛠️', '🔧'],
  'staff-shield': ['🛡️'],
  person: ['👤'],
  search: ['🔍', '🔎'],
  website: ['🌐'],
  nextpage: ['▶️'],
  lastpage: ['◀️'],
  subtract: ['➖'],
  back: ['↩️'],
  student: ['🎓'],
  partner: ['🤝'],
  developer: ['💻'],
};

function fileFor(key) {
  const files = fs.readdirSync(DIR);
  if (key === 'staff-wrench') return files.find(f => f === '294025-staff.png');
  if (key === 'staff-shield') return files.find(f => f === '861752-staff.png');
  return files.find(f => f.endsWith(`-${key}.png`));
}

const table = new Map(); // emoji classique (sans U+FE0F) -> emoji du bot
let pattern = null;
const bare = s => s.replace(/\uFE0F/g, '');

// Discord n'affiche pas les emojis perso dans le code (`...` ou ```...```).
// On remplace seulement le texte qui est en dehors du code.
function replaceText(s) {
  if (!pattern) return s;
  return s
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) => (i % 2 ? part : part.replace(pattern, (m) => table.get(bare(m)).toString())))
    .join('');
}

// Les emojis d'application ne s'affichent pas dans les embeds ni dans les
// messages Components V2 (panneaux). On garde alors les emojis classiques.
function textCanRender(value) {
  let ok = true;
  const visit = (v) => {
    if (!ok || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) visit(x); return; }
    if (v.flags !== undefined && (Number(v.flags) & 32768)) ok = false;
    if (Array.isArray(v.embeds) && v.embeds.length) ok = false;
    if (v.embed) ok = false;
    for (const x of Object.values(v)) visit(x);
  };
  visit(value);
  return ok;
}

function walk(value, key, textOk) {
  if (value && typeof value.toJSON === 'function') value = value.toJSON();
  if (typeof value === 'string') {
    return textOk && ['content', 'description', 'value'].includes(key) ? replaceText(value) : value;
  }
  if (Array.isArray(value)) return value.map(v => walk(v, key, textOk));
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value;
  if (key === 'emoji' && !value.id && value.name) {
    const e = table.get(bare(value.name));
    return e ? { id: e.id, name: e.name, animated: e.animated } : value;
  }
  // Les valeurs des menus et des champs de saisie ne doivent pas changer.
  const isInput = 'label' in value || value.type === 4;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isInput && (k === 'value' || k === 'description') ? v : walk(v, k, textOk);
  }
  return out;
}

async function install(client) {
  const existing = await client.application.emojis.fetch();
  for (const [key, chars] of Object.entries(MAP)) {
    const file = fileFor(key);
    if (!file) continue;
    const name = `gl_${key.replace('-', '_')}`;
    let emoji = existing.find(e => e.name === name);
    if (!emoji) {
      try { emoji = await client.application.emojis.create({ attachment: path.join(DIR, file), name }); }
      catch (e) { console.error(`[emojis] ${name} :`, e.message); continue; }
    }
    for (const c of chars) table.set(bare(c), emoji);
  }
  if (!table.size) return;
  pattern = new RegExp([...table.keys()].map(c => `${c}\\uFE0F?`).join('|'), 'gu');

  if (client.rest.emojisPatched) return;
  client.rest.emojisPatched = true;
  const request = client.rest.request.bind(client.rest);
  client.rest.request = (options) => {
    const route = options.fullRoute || '';
    const isMessage = /^\/(channels\/\d+\/(messages|threads)|interactions|webhooks)/.test(route);
    if (isMessage && options.body) {
      const textOk = textCanRender(options.body);
      options = { ...options, body: walk(options.body, null, textOk) };
    }
    return request(options);
  };
}

module.exports = { install };
