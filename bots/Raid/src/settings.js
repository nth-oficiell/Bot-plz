// Réglages du bot Raid (simulation), modifiables avec +panel.
// Stockés dans data/raid.json (le dossier data/ du bot est conservé par le manager lors des mises à jour).
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'raid.json');

// Commandes configurables (les alias destroy -> nuke et help -> tools suivent leur commande).
const COMMANDS = ['raid', 'nuke', 'spam', 'banall', 'kickall', 'dmall', 'delroles', 'servername', 'massnick'];
const ALIASES = { destroy: 'nuke', help: 'tools' };
const LIMITS = {
  channels: [0, 500],
  messages: [0, 200],
  members: [0, 10000000],
  roles: [0, 1000],
};
const TEXTS = { spamText: 100, serverName: 80, nick: 50 };

const DEFAULTS = Object.freeze({
  channels: 25,
  messages: 40,
  members: 0, // 0 = nombre réel de membres du serveur
  roles: 0, // 0 = nombre réel de rôles du serveur
  spamText: 'Serveur raid',
  serverName: 'Serveur Raidé',
  nick: 'raide',
  enabled: Object.freeze(Object.fromEntries(COMMANDS.map(c => [c, true]))),
});

function clampInt(value, [min, max], fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function cleanText(value, fallback, max) {
  const t = String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  return t || fallback;
}

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const enabled = {};
  for (const c of COMMANDS) enabled[c] = !(s.enabled && s.enabled[c] === false);
  return {
    channels: clampInt(s.channels, LIMITS.channels, DEFAULTS.channels),
    messages: clampInt(s.messages, LIMITS.messages, DEFAULTS.messages),
    members: clampInt(s.members, LIMITS.members, DEFAULTS.members),
    roles: clampInt(s.roles, LIMITS.roles, DEFAULTS.roles),
    spamText: cleanText(s.spamText, DEFAULTS.spamText, TEXTS.spamText),
    serverName: cleanText(s.serverName, DEFAULTS.serverName, TEXTS.serverName),
    nick: cleanText(s.nick, DEFAULTS.nick, TEXTS.nick),
    enabled,
  };
}

function readFile() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return null;
  }
}

function write(s) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, FILE);
}

function get() {
  return normalize(readFile());
}

function save(raw) {
  const s = normalize(raw);
  write(s);
  return s;
}

// Applique un patch (nombres, textes ou commandes activees/desactivees).
function update(patch = {}) {
  const cur = get();
  const next = { ...cur, enabled: { ...cur.enabled } };
  for (const key of Object.keys(LIMITS)) {
    if (patch[key] !== undefined) next[key] = clampInt(patch[key], LIMITS[key], cur[key]);
  }
  for (const key of Object.keys(TEXTS)) {
    if (patch[key] !== undefined) next[key] = cleanText(patch[key], cur[key], TEXTS[key]);
  }
  if (patch.enabled && typeof patch.enabled === 'object') {
    for (const c of COMMANDS) if (patch.enabled[c] !== undefined) next.enabled[c] = Boolean(patch.enabled[c]);
  }
  return save(next);
}

function toggle(command) {
  const cmd = ALIASES[command] || command;
  if (!COMMANDS.includes(cmd)) return null;
  const cur = get();
  cur.enabled[cmd] = !cur.enabled[cmd];
  save(cur);
  return cur.enabled[cmd];
}

function reset() {
  return save({
    ...DEFAULTS,
    enabled: Object.fromEntries(COMMANDS.map(c => [c, true])),
  });
}

function isEnabled(command) {
  if (command === 'tools' || command === 'help' || command === 'panel') return true;
  const cmd = ALIASES[command] || command;
  if (!COMMANDS.includes(cmd)) return false;
  const cur = get();
  return cur.enabled[cmd] !== false;
}

module.exports = { FILE, COMMANDS, ALIASES, LIMITS, TEXTS, DEFAULTS, normalize, get, save, update, toggle, reset, isEnabled };
