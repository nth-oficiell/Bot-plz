// Réglages des bots depuis le panel web.
//
// Deux niveaux :
//  - « Configuration du bot » : les champs de product.json (defaults), enregistrés dans
//    config.js de la copie du client. Les bots relisent config.js tout seuls (botconfig).
//  - « Réglages du serveur » : ce que chaque bot garde serveur par serveur.
//
// Les bots tournent dans le même processus que le manager : on passe par leurs propres
// modules (même cache require), donc un changement est pris en compte tout de suite.
// Chaque bot décrit ses réglages avec un schéma ; le panel l'affiche sans code spécial.
//
// Raid, Dmall, Everyone et Boost n'ont volontairement aucun réglage ici.
const fs = require('fs');
const path = require('path');

const BLOCKED = new Set(['Raid', 'Dmall', 'Everyone', 'Boost']);

const fail = (status, message) => Object.assign(new Error(message), { status });

// ------------------------------------------------------------------ outils discord

const TEXT_TYPES = [0, 5];
const VOICE_TYPES = [2, 13];
const CHANNEL_SOURCES = { text: TEXT_TYPES, voice: VOICE_TYPES, category: [4], any: [0, 2, 4, 5, 13], members: [0, 2, 4, 5, 13, 15] };

function guildOf(client, gid) {
  const g = client?.guilds?.cache?.get(String(gid));
  if (!g) throw fail(404, 'Le bot doit être en ligne et présent sur ce serveur.');
  return g;
}

function channelsOf(guild, types) {
  return [...guild.channels.cache.values()]
    .filter(c => types.includes(c.type))
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map(c => ({ id: c.id, name: c.name, type: c.type }));
}

function rolesOf(guild) {
  const top = guild.members?.me?.roles?.highest?.position ?? 0;
  return [...guild.roles.cache.values()]
    .filter(r => r.id !== guild.id)
    .sort((a, b) => b.position - a.position)
    .map(r => ({ id: r.id, name: r.name, usable: !r.managed && r.position < top }));
}

// ------------------------------------------------------------------ validation générique

function clean(field, raw, guild) {
  const t = field.type;
  if (t === 'bool') return Boolean(raw);
  if (t === 'number') {
    const n = Number(raw);
    if (!Number.isFinite(n) || (field.decimals ? Math.round(n * 100) !== n * 100 && Math.abs(Math.round(n * 100) / 100 - n) > 1e-9 : !Number.isInteger(n))) throw fail(400, `« ${field.label} » ${field.decimals ? 'doit être un nombre avec deux chiffres après la virgule au plus' : 'doit être un nombre entier'}.`);
    if (field.min != null && n < field.min) throw fail(400, `« ${field.label} » : minimum ${field.min}.`);
    if (field.max != null && n > field.max) throw fail(400, `« ${field.label} » : maximum ${field.max}.`);
    return n;
  }
  if (t === 'select') {
    const v = String(raw ?? '');
    if (!field.options.some(o => o.value === v)) throw fail(400, `« ${field.label} » : choix invalide.`);
    return v;
  }
  if (t === 'channel') {
    if (!raw) {
      if (field.required) throw fail(400, `« ${field.label} » : choisis un salon.`);
      return null;
    }
    const id = String(raw);
    const types = CHANNEL_SOURCES[field.source] || TEXT_TYPES;
    const ch = guild?.channels?.cache?.get(id);
    if (!ch || !types.includes(ch.type)) throw fail(400, `« ${field.label} » : salon introuvable.`);
    return id;
  }
  if (t === 'channels') {
    const types = CHANNEL_SOURCES[field.source] || TEXT_TYPES;
    return [...new Set((Array.isArray(raw) ? raw : []).map(String))].filter(id => types.includes(guild?.channels?.cache?.get(id)?.type)).slice(0, field.maxItems || 50);
  }
  if (t === 'lines') {
    const lines = [...new Set((Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n/)).map(x => String(x).trim()).filter(Boolean))];
    if (field.maxItems && lines.length > field.maxItems) throw fail(400, `« ${field.label} » : ${field.maxItems} lignes maximum.`);
    for (const l of lines) {
      if (l.length > (field.maxLength || 200)) throw fail(400, `« ${field.label} » : ${field.maxLength || 200} caractères maximum par ligne.`);
      if (field.format === 'id' && !/^\d{15,22}$/.test(l)) throw fail(400, `« ${field.label} » : « ${l} » n’est pas un identifiant Discord.`);
    }
    return lines;
  }
  if (t === 'list') {
    const items = Array.isArray(raw) ? raw : [];
    if (field.maxItems && items.length > field.maxItems) throw fail(400, `« ${field.label} » : ${field.maxItems} maximum.`);
    return items.map((it, i) => {
      const src = it && typeof it === 'object' ? it : {};
      const old = (field.value || []).find(o => o._id && o._id === src._id);
      const out = src._id ? { _id: String(src._id).slice(0, 80) } : {};
      for (const f of field.fields) {
        try { out[f.key] = clean({ ...f, value: old ? old[f.key] : f.value }, f.key in src ? src[f.key] : f.value, guild); } catch (e) {
          throw fail(e.status || 400, `${field.itemLabel || field.label} ${i + 1} : ${e.message}`);
        }
      }
      return out;
    });
  }
  if (t === 'choices') {
    const known = new Set(field.options.map(o => o.value));
    return [...new Set((Array.isArray(raw) ? raw : []).map(String))].filter(x => known.has(x));
  }
  // Image envoyée par le navigateur : jamais un lien, pour que le manager n'aille rien chercher ailleurs.
  if (t === 'image') {
    const img = String(raw ?? '');
    if (!/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(img)) throw fail(400, `« ${field.label} » : envoie une image PNG, JPG, GIF ou WebP.`);
    return img;
  }
  if (t === 'color') {
    const c = String(raw ?? '').trim().toLowerCase();
    if (!c) return '';
    const m = /^#?([0-9a-f]{6})$/.exec(c);
    if (!m) throw fail(400, `« ${field.label} » : écris une couleur comme #8b7cff.`);
    return `#${m[1]}`;
  }
  if (t === 'role') {
    if (!raw) {
      if (field.required) throw fail(400, `« ${field.label} » : choisis un rôle.`);
      return null;
    }
    const id = String(raw);
    if (!guild?.roles?.cache?.has(id) || id === guild.id) throw fail(400, `« ${field.label} » : rôle introuvable.`);
    if (field.give && id !== field.value) {
      const role = guild.roles.cache.get(id);
      if (role.managed || role.position >= (guild.members?.me?.roles?.highest?.position ?? 0)) throw fail(400, `« ${field.label} » : le bot ne peut pas donner ce rôle, place le rôle du bot au-dessus.`);
    }
    return id;
  }
  if (t === 'roles') {
    const list = Array.isArray(raw) ? raw.map(String) : [];
    const ok = [...new Set(list)].filter(id => guild?.roles?.cache?.has(id) && id !== guild.id);
    if (field.maxItems && ok.length > field.maxItems) throw fail(400, `« ${field.label} » : ${field.maxItems} rôles maximum.`);
    return ok;
  }
  // text, textarea, url, id, secret
  const v = String(raw ?? '').trim();
  const max = field.maxLength || (t === 'textarea' ? 2000 : 300);
  if (v.length > max) throw fail(400, `« ${field.label} » : ${max} caractères maximum.`);
  if (field.required && !v) throw fail(400, `« ${field.label} » ne peut pas être vide.`);
  if (field.noSpace && /\s/.test(v)) throw fail(400, `« ${field.label} » ne doit pas contenir d'espace.`);
  if (t === 'url' && v && !/^https?:\/\/\S+$/i.test(v)) throw fail(400, `« ${field.label} » doit être un lien http(s).`);
  if (t === 'id' && v && !/^\d{15,22}$/.test(v)) throw fail(400, `« ${field.label} » doit être un identifiant Discord.`);
  return v;
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const extras = require('./gestionextras');
const more = require('./botextras');
const panel = require('./botpanel');
const guildconf = require('./guildconf');

// Garde seulement les champs connus, valides et réellement modifiés.
// Un secret laissé vide ne change pas.
function cleanValues(sections, values, guild) {
  const out = {};
  const v = values && typeof values === 'object' ? values : {};
  for (const s of sections) {
    for (const f of s.fields) {
      if (f.readOnly || !(f.key in v)) continue;
      if ((f.type === 'secret' || f.type === 'image') && !String(v[f.key] ?? '').trim()) continue;
      const val = clean(f, v[f.key], guild);
      const cur = f.type === 'text' || f.type === 'textarea' || f.type === 'url' || f.type === 'id' ? String(f.value ?? '') : f.value;
      if (f.type !== 'secret' && same(val, cur)) continue;
      out[f.key] = val;
    }
  }
  return out;
}

// Le panel ne reçoit jamais la valeur d'un secret, seulement s'il est rempli.
function publicSections(sections) {
  return sections.map(s => ({
    ...s,
    fields: s.fields.map(f => (f.type === 'secret' ? { ...f, value: '', isSet: Boolean(f.value) } : f)),
  }));
}

// ------------------------------------------------------------------ configuration du bot

const BOT_FIELDS = {
  prefix: { label: 'Préfixe des commandes', type: 'text', maxLength: 5, required: true, noSpace: true },
  botName: { label: 'Nom affiché du bot', type: 'text', maxLength: 40 },
  helpGif: { label: 'GIF ou image du menu d’aide', type: 'url', maxLength: 500, hint: 'Lien direct (cdn.discordapp.com, imgur…). Vide = aucun.' },
  creatorID: { label: 'ID Discord du créateur', type: 'id' },
  support: { label: 'Lien du serveur support', type: 'url', maxLength: 200 },
  ownerRoleId: { label: 'ID du rôle owner', type: 'id' },
  verifyRoleId: { label: 'ID du rôle donné après vérification', type: 'id' },
  clientId: { label: 'Client ID de l’application', type: 'id' },
  clientSecret: { label: 'Client secret', type: 'secret', hint: 'Laisse vide pour garder la valeur actuelle.' },
  redirectUri: { label: 'Redirect URI', type: 'url', maxLength: 300 },
  relayUrl: { label: 'Adresse du relais', type: 'url', maxLength: 300 },
  publicUrl: { label: 'Adresse publique', type: 'url', maxLength: 300 },
  defaultVolume: { label: 'Volume au démarrage (%)', type: 'number', min: 1, max: 100 },
  idleMinutes: { label: 'Quitter le vocal après (minutes sans musique)', type: 'number', min: 1, max: 120, restart: true },
  backupMax: { label: 'Sauvegardes maximum par personne', type: 'number', min: 1, max: 25 },
  backupCooldown: { label: 'Attente entre deux sauvegardes (minutes)', type: 'number', min: 5, max: 1440 },
  backupModules: { label: 'Déjà cochés dans le panneau de sauvegarde', type: 'choices', options: [['channels', 'Salons'], ['settings', 'Paramètres'], ['categories', 'Catégories'], ['roles', 'Rôles'], ['members', 'Membres'], ['bans', 'Bannis'], ['emojis', 'Émojis'], ['stickers', 'Stickers'], ['messages', 'Messages']].map(([value, label]) => ({ value, label })) },
  lavalinkHost: { label: 'Hôte Lavalink', type: 'text', maxLength: 200, restart: true },
  lavalinkPort: { label: 'Port Lavalink', type: 'number', min: 1, max: 65535, restart: true },
  lavalinkPassword: { label: 'Mot de passe Lavalink', type: 'secret', restart: true, hint: 'Laisse vide pour garder la valeur actuelle.' },
  lavalinkSecure: { label: 'Lavalink en HTTPS (secure)', type: 'bool', restart: true },
  // Touchent la machine qui héberge le manager : réservés aux owners.
  port: { label: 'Port du serveur web', type: 'number', min: 1, max: 65535, ownerOnly: true, restart: true },
  tlsCert: { label: 'Fichier du certificat TLS', type: 'text', maxLength: 300, ownerOnly: true, restart: true },
  tlsKey: { label: 'Fichier de la clé TLS', type: 'text', maxLength: 300, ownerOnly: true, restart: true },
};
// Le lien du serveur support n'est pas modifiable (ni sur le site, ni par les clients).
const BOT_SKIP = new Set(['allowedProducts', 'support']);

function readCopyConfig(sub, runner) {
  const file = path.join(runner.dirOf(sub), 'config.js');
  if (!fs.existsSync(file)) throw fail(409, 'Démarre le bot une première fois, puis reviens ici.');
  try {
    delete require.cache[require.resolve(file)];
    return { file, cfg: require(file) || {} };
  } catch {
    throw fail(500, 'config.js du bot illisible.');
  }
}

function botSections(sub, runner, isOwner) {
  if (BLOCKED.has(sub.product)) return [];
  const defaults = runner.metaOf(sub.product).defaults || {};
  const keys = Object.keys(defaults).filter(k => !BOT_SKIP.has(k));
  const ctx = botContext(sub, runner, isOwner);
  const extra = [panel.statusSection(sub), ...(more.BOT[sub.product]?.sections(ctx) || []), ...(panel.BOT[sub.product]?.sections(ctx) || [])];
  if (!keys.length) return extra;
  let cfg = {};
  try { cfg = readCopyConfig(sub, runner).cfg; } catch {}
  const fields = keys.map(key => {
    const meta = BOT_FIELDS[key] || { label: key, type: typeof defaults[key] === 'number' ? 'number' : typeof defaults[key] === 'boolean' ? 'bool' : 'text', maxLength: 500 };
    const value = cfg[key] !== undefined ? cfg[key] : defaults[key];
    return { key, ...meta, value, readOnly: Boolean(meta.ownerOnly && !isOwner) };
  });
  return [{ id: 'bot', title: 'Réglages du bot', desc: 'Valables sur tous les serveurs de ce bot.', fields }, ...extra];
}

// Tout ce dont les réglages « bot entier » ont besoin.
function botContext(sub, runner, isOwner) {
  return {
    sub, runner, isOwner, dir: runner.dirOf(sub), blocked: BLOCKED, client: runner.get(sub.id) || null,
    get products() { return require('./shop').allProducts(); },
    saveDb: () => require('./db').save(),
  };
}

async function getBotSettings(sub, runner, isOwner) {
  if (BLOCKED.has(sub.product)) throw fail(400, 'Ce bot n’a pas de configuration réglable ici.');
  const sections = [await more.profileSection(runner.get(sub.id)), ...botSections(sub, runner, isOwner)];
  return { scope: 'bot', title: `Configuration · ${sub.product}`, sections: publicSections(sections) };
}

async function applyBotSettings(sub, runner, isOwner, body) {
  if (BLOCKED.has(sub.product)) throw fail(400, 'Ce bot n’a pas de configuration réglable ici.');
  const sections = [await more.profileSection(runner.get(sub.id)), ...botSections(sub, runner, isOwner)];
  const all = cleanValues(sections, body?.values, null);
  const labels = Object.keys(all).map(k => sections.flatMap(s => s.fields).find(f => f.key === k)?.label || k);
  if (!labels.length) return { changed: [], restart: false };
  const ctx = botContext(sub, runner, isOwner);
  // Champs de config.js d'un côté, réglages gardés ailleurs (base du bot, profil Discord) de l'autre.
  const own = new Set(sections.find(s => s.id === 'bot')?.fields.map(f => f.key));
  const values = Object.fromEntries(Object.entries(all).filter(([k]) => own.has(k)));
  panel.BOT[sub.product]?.check?.(ctx, all);
  more.BOT[sub.product]?.save(ctx, all);
  panel.BOT[sub.product]?.save?.(ctx, all);
  panel.saveConf(ctx.dir, 'bot', all);
  panel.saveStatus(ctx, all);
  const restart = writeBotConfig(sub, runner, sections, values);
  await more.saveProfile(ctx, all);
  return { changed: labels, restart };
}

function writeBotConfig(sub, runner, sections, values) {
  const keys = Object.keys(values);
  if (!keys.length) return false;
  const { file, cfg } = readCopyConfig(sub, runner);
  const next = { ...cfg, ...values };
  const content = `// Fichier genere automatiquement par le bot manager.\nmodule.exports = ${JSON.stringify(next, null, 2)};\n`;
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
  const byKey = Object.fromEntries(sections.find(s => s.id === 'bot').fields.map(f => [f.key, f]));
  return keys.some(k => byKey[k]?.restart);
}

// ------------------------------------------------------------------ réglages par serveur

function req(dir, rel) {
  const file = path.join(dir, rel);
  if (!fs.existsSync(file)) throw fail(409, 'Cette copie du bot est trop ancienne : un owner doit lancer /sync, puis réessaie.');
  return require(file);
}

const PUNISH = [
  { value: 'derank', label: 'Derank (retirer les rôles)' },
  { value: 'kick', label: 'Expulsion' },
  { value: 'ban', label: 'Bannissement' },
];

// Paliers de sanctions automatiques (Gestion et Gestion V4) : 5 cases dans le panel.
const WARN_SLOTS = 5;
const WARN_ACTIONS = [
  { value: 'none', label: '—' },
  { value: 'mute', label: 'Mute' },
  { value: 'kick', label: 'Expulsion' },
  { value: 'ban', label: 'Bannissement' },
];

function warnSections(ws, guildId) {
  if (!ws) return [];
  const cfg = ws.config(guildId);
  const fields = [{ key: 'ws.enabled', label: 'Sanctions automatiques activées', type: 'bool', value: cfg.enabled }];
  for (let n = 0; n < WARN_SLOTS; n++) {
    const r = cfg.rules[n];
    const row = `Palier ${n + 1}`;
    fields.push(
      { key: `ws.${n}.count`, row, label: 'Avertissements', type: 'number', min: 0, max: 100, value: r ? r.count : 0 },
      { key: `ws.${n}.action`, row, label: 'Sanction', type: 'select', options: WARN_ACTIONS, value: r ? r.action : 'none' },
      { key: `ws.${n}.minutes`, row, label: 'Durée du mute (min)', type: 'number', min: 1, max: 40320, value: r?.duration ? Math.round(r.duration / 60000) : 60 },
    );
  }
  return [{ id: 'warns', title: 'Sanctions automatiques', desc: 'Sanction donnée quand un membre atteint ce nombre d’avertissements. Mets 0 pour vider un palier.', fields }];
}

function saveWarns(ws, guildId, v) {
  if (!ws || !Object.keys(v).some(k => k.startsWith('ws.'))) return;
  const cfg = ws.config(guildId);
  const rules = [];
  for (let n = 0; n < WARN_SLOTS; n++) {
    const cur = cfg.rules[n];
    const count = v[`ws.${n}.count`] ?? cur?.count ?? 0;
    const action = v[`ws.${n}.action`] ?? cur?.action ?? 'none';
    const minutes = v[`ws.${n}.minutes`] ?? (cur?.duration ? Math.round(cur.duration / 60000) : 60);
    if (!count || action === 'none') continue;
    rules.push(action === 'mute' ? { count, action, duration: minutes * 60000 } : { count, action });
  }
  // Les paliers au-delà des 5 cases (ajoutés par commande) sont gardés.
  const extra = cfg.rules.slice(WARN_SLOTS).filter(r => !rules.some(x => x.count === r.count));
  ws.setConfig(guildId, { enabled: 'ws.enabled' in v ? v['ws.enabled'] : cfg.enabled, rules: [...rules, ...extra] });
}

// Niveaux : même module dans les deux bots Gestion.
function levelExtraFields(lv) {
  return [
    { key: 'lv.stack', label: 'Garder tous les rôles gagnés (sinon seulement le plus haut)', type: 'bool', value: Boolean(lv.stack) },
    {
      key: 'lv.rewards', label: 'Rôles gagnés par niveau', type: 'list', maxItems: 25, itemLabel: 'Récompense', addLabel: 'Ajouter une récompense', compact: true,
      fields: [
        { key: 'level', label: 'Niveau', type: 'number', min: 1, max: 500, value: 5 },
        { key: 'roleId', label: 'Rôle', type: 'role', required: true, value: null },
      ],
      value: lv.rewards.map(r => ({ level: r.level, roleId: r.roleId })),
    },
    { key: 'lv.noXpChannels', label: 'Salons sans XP', type: 'channels', source: 'members', value: lv.noXpChannels },
    { key: 'lv.noXpRoles', label: 'Rôles sans XP', type: 'roles', maxItems: 50, value: lv.noXpRoles },
  ];
}

function saveLevels(levels, gid, v) {
  if (!Object.keys(v).some(k => k.startsWith('lv.'))) return;
  const cur = levels.config(gid);
  const patch = {};
  for (const k of ['enabled', 'xpMin', 'xpMax', 'cooldown', 'message', 'stack', 'rewards', 'noXpChannels', 'noXpRoles']) if (`lv.${k}` in v) patch[k] = v[`lv.${k}`];
  if (patch.message === '') patch.message = levels.DEFAULT_MESSAGE;
  const announce = 'lv.announce' in v ? v['lv.announce'] : cur.channelId !== 'off';
  const ch = 'lv.channelId' in v ? v['lv.channelId'] : (cur.channelId === 'off' ? null : cur.channelId);
  patch.channelId = announce ? (ch || null) : 'off';
  levels.setConfig(gid, patch);
}

// Un bot qui décrit ses réglages dans src/schema.js : son src/reglages.js donne les sections et les enregistre.
const parSchema = {
  load: dir => ({ reglages: req(dir, 'src/reglages.js') }),
  sections: (m, guild) => m.reglages.siteSections(guild),
  save(m, guild, v) {
    const error = m.reglages.siteSave(guild, v);
    if (error) throw fail(400, error);
  },
};

const GUILD_ADAPTERS = {
  ...more.GUILD,

  // ---------------------------------------------------------------- Games : ses réglages et les questions du serveur
  Games: {
    load: dir => ({ ...parSchema.load(dir), questions: req(dir, 'src/questions.js') }),
    sections: (m, guild) => [...parSchema.sections(m, guild), m.questions.siteSection(guild.id)],
    save(m, guild, v) {
      const error = 'questions' in v ? m.questions.replace(guild.id, v.questions) : null;
      if (error) throw fail(400, error);
      parSchema.save(m, guild, v);
    },
  },

  // ---------------------------------------------------------------- Gestion (classique)
  Gestion: {
    load: dir => ({
      store: req(dir, 'src/store.js'),
      logs: req(dir, 'src/logs.js'),
      automod: req(dir, 'src/automod.js'),
      antiraid: req(dir, 'src/antiraid.js'),
      leave: req(dir, 'src/leave.js'),
      levels: fs.existsSync(path.join(dir, 'src/levels.js')) ? require(path.join(dir, 'src/levels.js')) : null,
      ws: fs.existsSync(path.join(dir, 'src/warnsanctions.js')) ? require(path.join(dir, 'src/warnsanctions.js')) : null,
      x: extras.load(dir),
    }),
    sections(m, guild) {
      const gid = guild.id;
      const am = m.automod.settings(gid);
      const raid = m.antiraid.settings(gid);
      const leave = { ...m.leave.DEFAULTS, ...(m.store.peek(gid, m.leave.KEY) || {}) };
      const autorole = m.store.peek(gid, 'autorole')?.roles || [];
      const lv = m.levels ? m.levels.config(gid) : null;
      const L = m.levels?.LIMITS || {};
      return [
        {
          id: 'general', title: 'Préfixe et apparence',
          fields: [
            { key: 'prefix', label: 'Préfixe sur ce serveur', type: 'text', maxLength: 5, noSpace: true, value: m.store.peek(gid, 'prefix')?.value || '', placeholder: 'Vide = préfixe du bot' },
            { key: 'g.color', label: 'Couleur des messages du bot', type: 'color', value: m.store.peek(gid, 'color')?.value != null ? `#${Number(m.store.peek(gid, 'color').value).toString(16).padStart(6, '0')}` : '', placeholder: 'Vide = couleur du bot' },
            { key: 'g.cooldown', label: 'Délai entre deux commandes activé', type: 'bool', value: Boolean(m.store.peek(gid, 'cooldown')?.enabled) },
            { key: 'g.cooldownSeconds', label: 'Délai (secondes)', type: 'number', min: 1, max: 3600, value: m.store.peek(gid, 'cooldown')?.seconds ?? 3 },
          ],
        },
        ...(lv ? [{
          id: 'levels', title: 'Niveaux',
          fields: [
            { key: 'lv.enabled', label: 'Système de niveaux activé', type: 'bool', value: Boolean(lv.enabled) },
            { key: 'lv.announce', label: 'Annoncer les passages de niveau', type: 'bool', value: lv.channelId !== 'off' },
            { key: 'lv.xpMin', label: 'XP minimum par message', type: 'number', min: L.xpMin?.[0] ?? 1, max: L.xpMin?.[1] ?? 500, value: lv.xpMin },
            { key: 'lv.xpMax', label: 'XP maximum par message', type: 'number', min: L.xpMax?.[0] ?? 1, max: L.xpMax?.[1] ?? 1000, value: lv.xpMax },
            { key: 'lv.cooldown', label: 'Délai entre deux gains (secondes)', type: 'number', min: L.cooldown?.[0] ?? 0, max: L.cooldown?.[1] ?? 3600, value: lv.cooldown },
            { key: 'lv.channelId', label: 'Salon des annonces', type: 'channel', source: 'text', value: lv.channelId && lv.channelId !== 'off' ? lv.channelId : null, hint: 'Aucun = dans le salon du message.' },
            { key: 'lv.message', label: 'Message d’annonce', type: 'textarea', maxLength: 500, value: lv.message || '', hint: 'Variables : {user}, {username}, {level}, {server}' },
            ...levelExtraFields(lv),
          ],
        }] : []),
        ...warnSections(m.ws, gid),
        {
          id: 'logs', title: 'Salons de logs',
          fields: [
            { key: 'logs.default', label: 'Salon des logs (par défaut)', type: 'channel', source: 'text', value: m.store.peek(gid, 'logs')?.channelId || null },
            ...Object.entries(m.logs.TYPES).map(([k, label]) => ({ key: `logs.${k}`, label: label.charAt(0).toUpperCase() + label.slice(1), type: 'channel', source: 'text', value: m.logs.getChannelId(gid, k) })),
          ],
        },
        {
          id: 'cmdlog', group: 'Général', title: 'Logs des commandes',
          fields: [
            { key: 'g.cmdlog', label: 'Noter chaque commande utilisée', type: 'bool', value: Boolean(m.store.peek(gid, 'cmdlog')?.enabled) },
            { key: 'g.cmdlogChannel', label: 'Salon', type: 'channel', source: 'text', value: m.store.peek(gid, 'cmdlog')?.channelId || null },
          ],
        },
        {
          id: 'automod', title: 'Automod',
          fields: [
            { key: 'automod.antilink', label: 'Anti-liens', type: 'bool', value: Boolean(am.antilink) },
            { key: 'automod.antiinvite', label: 'Anti-invitations Discord', type: 'bool', value: Boolean(am.antiinvite) },
          ],
        },
        {
          id: 'raid', title: 'Protections antiraid',
          fields: [
            { key: 'raid.punition', label: 'Punition', type: 'select', options: PUNISH, value: raid.punition || 'derank' },
            ...m.antiraid.FLAGS.map(([k, label]) => ({ key: `raid.flag.${k}`, label, type: 'bool', value: m.antiraid.isOn(gid, k) })),
          ],
        },
        {
          id: 'join', title: 'Arrivées et départs',
          fields: [
            { key: 'autorole', label: 'Rôles donnés à l’arrivée', type: 'roles', maxItems: 10, value: autorole },
            { key: 'leave.enabled', label: 'Message de départ', type: 'bool', value: Boolean(leave.enabled) },
            { key: 'leave.channelId', label: 'Salon du message de départ', type: 'channel', source: 'text', value: leave.channelId || null },
            { key: 'leave.message', label: 'Texte du message de départ', type: 'textarea', maxLength: 1500, value: leave.message || '', hint: 'Variables : (user.displayname), (user.mention), (guild.name)…' },
          ],
        },
        ...extras.sections(m.x, guild),
      ];
    },
    async save(m, guild, v) {
      const gid = guild.id;
      await extras.save(m.x, guild, v);
      if ('g.color' in v) m.store.set(gid, 'color', { value: v['g.color'] ? parseInt(v['g.color'].slice(1), 16) : null });
      if ('g.cooldown' in v || 'g.cooldownSeconds' in v) {
        const c = { enabled: false, seconds: 3, ...(m.store.peek(gid, 'cooldown') || {}) };
        m.store.set(gid, 'cooldown', { ...c, enabled: v['g.cooldown'] ?? c.enabled, seconds: v['g.cooldownSeconds'] ?? c.seconds });
      }
      if ('g.cmdlog' in v || 'g.cmdlogChannel' in v) {
        const c = { enabled: false, channelId: null, ...(m.store.peek(gid, 'cmdlog') || {}) };
        m.store.set(gid, 'cmdlog', { ...c, enabled: v['g.cmdlog'] ?? c.enabled, channelId: 'g.cmdlogChannel' in v ? v['g.cmdlogChannel'] : c.channelId });
      }
      if ('prefix' in v) m.store.set(gid, 'prefix', { ...(m.store.peek(gid, 'prefix') || {}), value: v.prefix || null });
      if (m.levels) saveLevels(m.levels, gid, v);
      saveWarns(m.ws, gid, v);
      if ('logs.default' in v) m.store.set(gid, 'logs', { ...(m.store.peek(gid, 'logs') || {}), channelId: v['logs.default'] });
      for (const k of Object.keys(m.logs.TYPES)) if (`logs.${k}` in v) m.logs.setChannelId(gid, k, v[`logs.${k}`]);
      const am = m.automod.settings(gid);
      if ('automod.antilink' in v) am.antilink = v['automod.antilink'];
      if ('automod.antiinvite' in v) am.antiinvite = v['automod.antiinvite'];
      const raid = m.antiraid.settings(gid);
      if ('raid.punition' in v) raid.punition = v['raid.punition'];
      m.store.save();
      for (const [k] of m.antiraid.FLAGS) if (`raid.flag.${k}` in v) m.antiraid.setFlag(gid, k, v[`raid.flag.${k}`]);
      if ('autorole' in v) m.store.set(gid, 'autorole', { ...(m.store.peek(gid, 'autorole') || {}), roles: v.autorole });
      const leaveKeys = ['enabled', 'channelId', 'message'].filter(k => `leave.${k}` in v);
      if (leaveKeys.length) {
        const cur = { ...m.leave.DEFAULTS, ...(m.store.peek(gid, m.leave.KEY) || {}) };
        for (const k of leaveKeys) cur[k] = v[`leave.${k}`];
        if (!cur.message) cur.message = m.leave.DEFAULTS.message;
        m.store.set(gid, m.leave.KEY, cur);
      }
    },
  },

  // ---------------------------------------------------------------- Gestion V4
  // Tous ses réglages passent par ce schéma ; la lecture et l'écriture du cœur (préfixe, niveaux,
  // automod, protections) restent dans les modules de la copie du bot.
  'Gestion V4': {
    load: dir => ({
      settings: req(dir, 'src/settings.js'),
      store: req(dir, 'src/store.js'),
      logs: req(dir, 'src/logs.js'),
      levels: req(dir, 'src/levels.js'),
      automod: req(dir, 'src/automod.js'),
      antiraid: req(dir, 'src/antiraid.js'),
      leave: req(dir, 'src/leave.js'),
      ws: req(dir, 'src/warnsanctions.js'),
      x: extras.load(dir),
    }),
    sections(m, guild) {
      const gid = guild.id;
      const lv = m.levels.config(gid);
      const L = m.levels.LIMITS;
      const lc = m.logs.getConfig(gid);
      const am = m.automod.normalize(m.store.peek(gid, m.automod.KEY));
      const raid = m.store.peek(gid, m.antiraid.KEY || 'raid') || {};
      const leave = { ...m.leave.DEFAULTS, ...(m.store.peek(gid, m.leave.KEY || 'leave') || {}) };
      const def = m.settings.defaultPrefix();
      return [
        {
          id: 'general', group: 'Général', title: 'Préfixe et rôles',
          fields: [
            { key: 'prefix', label: 'Préfixe sur ce serveur', type: 'text', maxLength: 5, noSpace: true, value: m.store.peek(gid, 'prefix')?.value || '', placeholder: def },
            { key: 'modroles', label: 'Rôles modérateurs', type: 'roles', maxItems: 25, value: m.store.peek(gid, 'modroles')?.roles || [] },
            { key: 'muterole', label: 'Rôle ajouté lors d’un mute', type: 'role', give: true, value: m.store.peek(gid, 'muterole')?.roleId || null },
          ],
        },
        {
          id: 'logs', group: 'Général', title: 'Salons de logs',
          fields: [
            { key: 'logs.default', label: 'Salon des logs (par défaut)', type: 'channel', source: 'text', value: lc.channelId },
            ...Object.entries(m.logs.TYPES).map(([k, label]) => ({ key: `logs.${k}`, label: label.charAt(0).toUpperCase() + label.slice(1), type: 'channel', source: 'text', value: lc.typeChannels[k] || null })),
            { key: 'logev.messages', label: 'Noter les messages supprimés et modifiés', type: 'bool', value: lc.events.messages !== false },
            { key: 'logev.moderation', label: 'Noter la modération', type: 'bool', value: lc.events.moderation !== false },
            { key: 'logev.members', label: 'Noter les arrivées et départs', type: 'bool', value: lc.events.members !== false },
          ],
        },
        {
          id: 'levels', group: 'Communauté', title: 'Niveaux',
          fields: [
            { key: 'lv.enabled', label: 'Système de niveaux activé', type: 'bool', value: Boolean(lv.enabled) },
            { key: 'lv.announce', label: 'Annoncer les passages de niveau', type: 'bool', value: lv.channelId !== 'off' },
            { key: 'lv.xpMin', label: 'XP minimum par message', type: 'number', min: L.xpMin[0], max: L.xpMin[1], value: lv.xpMin },
            { key: 'lv.xpMax', label: 'XP maximum par message', type: 'number', min: L.xpMax[0], max: L.xpMax[1], value: lv.xpMax },
            { key: 'lv.cooldown', label: 'Délai entre deux gains (secondes)', type: 'number', min: L.cooldown[0], max: L.cooldown[1], value: lv.cooldown },
            { key: 'lv.channelId', label: 'Salon des annonces', type: 'channel', source: 'text', value: lv.channelId && lv.channelId !== 'off' ? lv.channelId : null, hint: 'Aucun = dans le salon du message.' },
            { key: 'lv.message', label: 'Message d’annonce', type: 'textarea', maxLength: 500, value: lv.message || '', hint: 'Variables : {user}, {username}, {level}, {server}' },
            ...levelExtraFields(lv),
          ],
        },
        ...warnSections(m.ws, gid),
        {
          id: 'automod', title: 'Automod',
          fields: [
            { key: 'automod.antilink', label: 'Anti-liens', type: 'bool', value: Boolean(am.antilink) },
            { key: 'automod.antiinvite', label: 'Anti-invitations Discord', type: 'bool', value: Boolean(am.antiinvite) },
            { key: 'automod.antispam', label: 'Anti-spam', type: 'bool', value: Boolean(am.antispam) },
            { key: 'automod.anticaps', label: 'Anti-majuscules', type: 'bool', value: Boolean(am.anticaps) },
            { key: 'automod.antimention', label: 'Anti-mentions de masse', type: 'bool', value: Boolean(am.antimention) },
            { key: 'amt.spamCount', label: 'Spam : nombre de messages', type: 'number', min: 2, max: 50, value: am.thresholds.spamCount },
            { key: 'amt.spamSeconds', label: 'Spam : en combien de secondes', type: 'number', min: 1, max: 120, value: Math.round(am.thresholds.spamWindowMs / 1000) },
            { key: 'amt.capsMin', label: 'Majuscules : longueur minimum', type: 'number', min: 1, max: 500, value: am.thresholds.capsMin },
            { key: 'amt.capsPercent', label: 'Majuscules : pourcentage', type: 'number', min: 1, max: 100, value: am.thresholds.capsPercent },
            { key: 'amt.mentionUsers', label: 'Mentions : membres', type: 'number', min: 1, max: 100, value: am.thresholds.mentionUsers },
            { key: 'amt.mentionRoles', label: 'Mentions : rôles', type: 'number', min: 1, max: 100, value: am.thresholds.mentionRoles },
            { key: 'automod.badwords', label: 'Mots interdits', type: 'lines', maxItems: 200, maxLength: 50, value: am.badwords },
            { key: 'automod.exemptRoles', label: 'Rôles ignorés', type: 'roles', maxItems: 25, value: am.exemptRoles },
            { key: 'automod.exemptChannels', label: 'Salons ignorés', type: 'channels', value: am.exemptChannels },
          ],
        },
        {
          id: 'raid', title: 'Protections antiraid',
          fields: [
            { key: 'raid.punition', label: 'Punition', type: 'select', options: PUNISH, value: raid.punition || 'derank' },
            ...m.antiraid.FLAGS.map(([k, label]) => ({ key: `raid.flag.${k}`, label, type: 'bool', value: m.antiraid.isOn(gid, k) })),
          ],
        },
        {
          id: 'join', title: 'Rôles d’arrivée et départs',
          fields: [
            { key: 'autorole', label: 'Rôles donnés à l’arrivée', type: 'roles', maxItems: 10, value: m.store.peek(gid, 'autorole')?.roles || [] },
            { key: 'leave.enabled', label: 'Message de départ', type: 'bool', value: Boolean(leave.enabled) },
            { key: 'leave.channelId', label: 'Salon du message de départ', type: 'channel', source: 'text', value: leave.channelId || null },
            { key: 'leave.message', label: 'Texte du message de départ', type: 'textarea', maxLength: 1500, value: leave.message || '', hint: 'Variables : (user.displayname), (user.mention), (guild.name)…' },
          ],
        },
        {
          id: 'autoresponder', group: 'Communauté', title: 'Réponses automatiques',
          fields: [{
            key: 'ar', label: 'Réponses', type: 'list', maxItems: 50, itemLabel: 'Réponse', addLabel: 'Ajouter une réponse',
            fields: [
              { key: 'trigger', label: 'Quand un message contient', type: 'text', maxLength: 100, required: true, value: '' },
              { key: 'response', label: 'Le bot répond', type: 'textarea', maxLength: 2000, required: true, value: '' },
            ],
            value: (m.store.peek(gid, 'autoresponder')?.triggers || []).map(t => ({ trigger: t.trigger, response: t.response })),
          }],
        },
        ...extras.sections(m.x, guild),
      ];
    },
    async save(m, guild, v) {
      const gid = guild.id;
      if ('ar' in v && new Set(v.ar.map(x => x.trigger.toLowerCase())).size !== v.ar.length) throw fail(400, 'Deux réponses automatiques ont le même déclencheur.');
      await extras.save(m.x, guild, v);
      if ('prefix' in v) { if (v.prefix) m.settings.setPrefix(gid, v.prefix); else m.settings.resetPrefix(gid); }
      if ('modroles' in v) m.store.set(gid, 'modroles', { roles: v.modroles });
      if ('muterole' in v) m.store.set(gid, 'muterole', { roleId: v.muterole });
      const patch = { typeChannels: {}, events: {} };
      if ('logs.default' in v) patch.channelId = v['logs.default'];
      for (const k of Object.keys(m.logs.TYPES)) if (`logs.${k}` in v) patch.typeChannels[k] = v[`logs.${k}`];
      for (const k of ['messages', 'moderation', 'members']) if (`logev.${k}` in v) patch.events[k] = v[`logev.${k}`];
      if ('channelId' in patch || Object.keys(patch.typeChannels).length || Object.keys(patch.events).length) m.logs.setConfig(gid, patch);
      saveLevels(m.levels, gid, v);
      saveWarns(m.ws, gid, v);
      if (Object.keys(v).some(k => k.startsWith('automod.') || k.startsWith('amt.'))) {
        const s = m.automod.normalize(m.store.peek(gid, m.automod.KEY));
        for (const k of ['antilink', 'antiinvite', 'antispam', 'anticaps', 'antimention', 'exemptRoles', 'exemptChannels']) if (`automod.${k}` in v) s[k] = v[`automod.${k}`];
        if ('automod.badwords' in v) s.badwords = [...new Set(v['automod.badwords'].map(w => w.toLowerCase()))];
        s.thresholds = { ...s.thresholds };
        for (const k of ['spamCount', 'capsMin', 'capsPercent', 'mentionUsers', 'mentionRoles']) if (`amt.${k}` in v) s.thresholds[k] = v[`amt.${k}`];
        if ('amt.spamSeconds' in v) s.thresholds.spamWindowMs = v['amt.spamSeconds'] * 1000;
        m.store.set(gid, m.automod.KEY, s);
      }
      if ('raid.punition' in v) { m.antiraid.settings(gid).punition = v['raid.punition']; m.store.save(); }
      for (const [k] of m.antiraid.FLAGS) if (`raid.flag.${k}` in v) m.antiraid.setFlag(gid, k, v[`raid.flag.${k}`]);
      if ('autorole' in v) m.store.set(gid, 'autorole', { ...(m.store.peek(gid, 'autorole') || {}), roles: v.autorole });
      const leaveKeys = ['enabled', 'channelId', 'message'].filter(k => `leave.${k}` in v);
      if (leaveKeys.length) {
        const cur = { ...m.leave.DEFAULTS, ...(m.store.peek(gid, 'leave') || {}) };
        for (const k of leaveKeys) cur[k] = v[`leave.${k}`];
        if (!cur.message) cur.message = m.leave.DEFAULTS.message;
        m.store.set(gid, 'leave', cur);
      }
      if ('ar' in v) {
        const old = m.store.peek(gid, 'autoresponder')?.triggers || [];
        m.store.set(gid, 'autoresponder', { triggers: v.ar.map(x => ({ createdAt: Date.now(), ...(old.find(o => o.trigger === x.trigger) || {}), ...x })) });
      }
    },
  },

  // ---------------------------------------------------------------- Shield (antiraid)
  Shield: {
    load: dir => ({
      db: req(dir, 'src/utils/db.js'),
      mods: req(dir, 'src/settings/modules.js'),
      jg: fs.existsSync(path.join(dir, 'src/utils/joinguard.js')) ? require(path.join(dir, 'src/utils/joinguard.js')) : null,
    }),
    sections(m, guild) {
      const g = m.db.guild(guild.id);
      const out = [{
        id: 'general', title: 'Général',
        fields: [{ key: 'logChannel', label: 'Salon des logs', type: 'channel', source: 'text', value: g.logChannel || null }],
      }];
      if (m.jg) {
        const c = m.jg.config(guild.id);
        const L = m.jg.LIMITS;
        out.push({
          id: 'joinguard', title: 'Anti-raid des arrivées',
          desc: 'Sanctionne les comptes trop récents et les vagues de membres qui arrivent en même temps.',
          fields: [
            { key: 'jg.enabled', label: 'Activé', type: 'bool', value: c.enabled },
            { key: 'jg.action', label: 'Sanction', type: 'select', options: [{ value: 'kick', label: 'Expulsion' }, { value: 'ban', label: 'Bannissement' }], value: c.action },
            { key: 'jg.minAgeDays', label: 'Âge minimum du compte (jours, 0 = aucun)', type: 'number', min: L.minAgeDays[0], max: L.minAgeDays[1], value: c.minAgeDays },
            { key: 'jg.raidMinutes', label: 'Protection après une vague (minutes)', type: 'number', min: L.raidMinutes[0], max: L.raidMinutes[1], value: c.raidMinutes },
            { key: 'jg.massCount', label: 'Vague : nombre de membres', type: 'number', min: L.massCount[0], max: L.massCount[1], value: c.massCount },
            { key: 'jg.massSeconds', label: 'Vague : en combien de secondes', type: 'number', min: L.massSeconds[0], max: L.massSeconds[1], value: c.massSeconds },
          ],
        });
      }
      const types = [
        { value: 'mute', label: 'Mute (exclusion temporaire)' },
        { value: 'kick', label: 'Expulsion' },
        { value: 'ban', label: 'Bannissement' },
        { value: 'derank', label: 'Derank (retirer les rôles)' },
      ];
      for (const [id, d] of Object.entries(m.mods)) {
        const mod = g.modules[id];
        const fields = [
          { key: `mod.${id}.enabled`, label: 'Activé', type: 'bool', value: Boolean(mod.enabled) },
          { key: `mod.${id}.count`, label: d.seconds == null ? 'Nombre de répétitions' : 'Nombre de messages', type: 'number', min: 2, max: id === 'chars' ? 500 : 100, value: mod.count },
        ];
        if (d.seconds != null) fields.push({ key: `mod.${id}.seconds`, label: 'Fenêtre (secondes)', type: 'number', min: 1, max: 3600, value: mod.seconds });
        fields.push(
          { key: `mod.${id}.type`, label: 'Sanction', type: 'select', options: types, value: mod.punishment?.type || 'mute' },
          { key: `mod.${id}.minutes`, label: 'Durée du mute (minutes)', type: 'number', min: 1, max: 40320, value: Math.round((mod.punishment?.duration || 600000) / 60000) },
        );
        out.push({ id: `mod-${id}`, title: d.label, desc: d.desc, fields });
      }
      return out;
    },
    save(m, guild, v) {
      const g = m.db.guild(guild.id);
      if ('logChannel' in v) g.logChannel = v.logChannel;
      if (m.jg) {
        const patch = {};
        for (const k of ['enabled', 'action', 'minAgeDays', 'raidMinutes', 'massCount', 'massSeconds']) if (`jg.${k}` in v) patch[k] = v[`jg.${k}`];
        if (Object.keys(patch).length) m.jg.setConfig(guild.id, patch);
      }
      for (const id of Object.keys(m.mods)) {
        const mod = g.modules[id];
        if (`mod.${id}.enabled` in v) mod.enabled = v[`mod.${id}.enabled`];
        if (`mod.${id}.count` in v) mod.count = v[`mod.${id}.count`];
        if (`mod.${id}.seconds` in v && mod.seconds != null) mod.seconds = v[`mod.${id}.seconds`];
        const type = v[`mod.${id}.type`] ?? mod.punishment?.type ?? 'mute';
        const minutes = v[`mod.${id}.minutes`];
        if (`mod.${id}.type` in v || minutes !== undefined) {
          mod.punishment = type === 'mute'
            ? { type, duration: (minutes ?? Math.round((mod.punishment?.duration || 600000) / 60000)) * 60000 }
            : { type };
        }
      }
      m.db.save();
    },
  },

  // ---------------------------------------------------------------- Giveaway
  Giveaway: {
    load: dir => ({ store: req(dir, 'src/panelstore.js'), giveaway: req(dir, 'src/giveaway.js') }),
    sections(m, guild) {
      const s = m.store.get(guild.id);
      return [{
        id: 'next', group: 'Giveaways', title: 'Nouveau giveaway',
        desc: 'Remplis le salon et le prix, puis lance. Ces réglages restent pour le suivant.',
        actions: [{ id: 'gw-start', label: 'Lancer le giveaway', primary: true, hint: 'Il part tout de suite dans le salon choisi.' }],
        fields: [
          { key: 'channel', label: 'Salon du giveaway', type: 'channel', source: 'text', value: s.channel || null },
          { key: 'prix', label: 'Prix à gagner', type: 'text', maxLength: 200, value: s.prix || '' },
          { key: 'title', label: 'Titre du message', type: 'text', maxLength: 200, value: s.title || '', placeholder: '🎉 **GIVEAWAY** 🎉' },
          { key: 'description', label: 'Description du message', type: 'textarea', maxLength: 1000, value: s.description || '', placeholder: 'Vide = texte par défaut' },
          { key: 'reaction', label: 'Emoji de participation', type: 'text', maxLength: 80, value: s.reaction || '', placeholder: '🎉' },
          { key: 'mode', label: 'Participation', type: 'select', options: [{ value: 'reaction', label: 'Par réaction' }, { value: 'button', label: 'Par bouton « Participer »' }], value: s.mode === 'button' ? 'button' : 'reaction' },
          { key: 'minutes', label: 'Durée (minutes)', type: 'number', min: 1, max: 60 * 24 * 60, value: s.end ? Math.round(s.end / 60000) : 720 },
          { key: 'winners', label: 'Nombre de gagnants', type: 'number', min: 1, max: 50, value: s.winners ?? 1 },
          { key: 'roleId', label: 'Rôle requis', type: 'role', value: s.roleId || null },
          { key: 'minAgeDays', label: 'Âge minimum du compte (jours)', type: 'number', min: 0, max: 365, value: Number(s.minAgeDays) || 0 },
          { key: 'boostersOnly', label: 'Boosters uniquement', type: 'bool', value: Boolean(s.boostersOnly) },
          { key: 'lanceur', label: 'Afficher l’organisateur', type: 'bool', value: Boolean(s.lanceur) },
        ],
      }];
    },
    save(m, guild, v) {
      const s = m.store.get(guild.id);
      if ('reaction' in v && v.reaction) {
        const parsed = m.giveaway.parseEmoji(v.reaction);
        if (!parsed) throw fail(400, 'Emoji de participation invalide.');
        if (parsed.id && !guild.emojis?.cache?.has(parsed.id)) throw fail(400, 'Cet emoji personnalisé n’appartient pas à ce serveur.');
      }
      for (const k of ['prix', 'title', 'description', 'reaction']) {
        if (!(k in v)) continue;
        if (v[k]) s[k] = v[k];
        else delete s[k];
      }
      if ('channel' in v) { if (v.channel) s.channel = v.channel; else delete s.channel; }
      if ('roleId' in v) { if (v.roleId) s.roleId = v.roleId; else delete s.roleId; }
      if ('mode' in v) s.mode = v.mode;
      if ('minutes' in v) s.end = v.minutes * 60000;
      if ('winners' in v) s.winners = v.winners;
      if ('minAgeDays' in v) s.minAgeDays = v.minAgeDays;
      if ('lanceur' in v) s.lanceur = v.lanceur;
      if ('boostersOnly' in v) s.boostersOnly = v.boostersOnly;
      m.store.save();
    },
  },

  // ---------------------------------------------------------------- Rank
  Rank: {
    load: dir => ({ store: req(dir, 'src/store.js'), set: req(dir, 'src/reglages.js'), ann: req(dir, 'src/annonces.js'), ranks: req(dir, 'src/ranks.js') }),
    sections(m, guild) {
      const g = m.store.get(guild.id), isRole = id => guild.roles.cache.has(id), users = ids => ids.filter(id => !isRole(id));
      const all = g.cats.flatMap(c => [...c.roles].reverse().filter(isRole).map(id => ({ value: id, label: `${guild.roles.cache.get(id).name} (${c.name})` })));
      const who = (key, label, ids, hint) => [
        { key: `${key}Roles`, label: `${label} : rôles`, type: 'roles', maxItems: 25, value: ids.filter(isRole), hint },
        { key: `${key}Users`, label: `${label} : membres`, type: 'lines', format: 'id', maxItems: 25, maxLength: 22, value: users(ids), hint: 'Identifiants Discord, un par ligne.' },
      ];
      return [{
        id: 'rankcats', group: 'Rangs', title: 'Catégories',
        desc: 'Chaque catégorie a ses rôles et ses accès. L’ordre des rangs et la limite de chaque accès se règlent sur Discord, avec /config. Pour tout régler d’un coup : /setup.',
        fields: [{
          key: 'rk.cats', label: 'Catégories', type: 'list', maxItems: m.set.MAX_CATS, itemLabel: 'Catégorie', addLabel: 'Ajouter une catégorie',
          value: g.cats.map(c => ({ _id: c.id, name: c.name, desc: c.desc, roles: c.roles.filter(isRole), acc: c.acc.map(a => a.id).filter(isRole), users: users(c.acc.map(a => a.id)), base: c.base.filter(isRole), keep: Boolean(c.keep), one: Boolean(c.one) })),
          fields: [
            { key: 'name', label: 'Nom', type: 'text', maxLength: m.set.NAME, required: true, placeholder: 'Modération' },
            { key: 'desc', label: 'Description', type: 'text', maxLength: 200 },
            { key: 'roles', label: 'Rangs', type: 'roles', maxItems: m.set.MAX_ROLES, value: [], hint: 'Rangés comme sur le serveur, du plus bas au plus haut.' },
            { key: 'acc', label: 'Rôles qui peuvent utiliser /rank ici', type: 'roles', maxItems: 25, value: [] },
            { key: 'users', label: 'Membres qui peuvent utiliser /rank ici', type: 'lines', format: 'id', maxItems: 25, maxLength: 22, value: [] },
            { key: 'base', label: 'Rôles communs', type: 'roles', maxItems: 10, value: [], hint: 'Donnés avec tous les rangs de la catégorie, par exemple un rôle « Staff ».' },
            { key: 'keep', label: 'Garder les rangs du dessous', type: 'bool', value: false },
            { key: 'one', label: 'Liée aux autres catégories liées', type: 'bool', value: false, hint: 'Un seul rang par membre parmi les catégories liées. La première de la liste est la plus haute.' },
          ],
        }],
      }, ...(all.length ? [{
        id: 'rankrules', group: 'Rangs', title: 'Réglages d’un rang',
        desc: 'Les rangs qu’il peut donner, et les rôles ajoutés ou enlevés avec lui. Un nouveau rang apparaît ici après l’enregistrement de sa catégorie.',
        fields: [{
          key: 'rk.ranks', label: 'Rangs réglés', type: 'list', maxItems: 100, itemLabel: 'Rang', addLabel: 'Régler un rang',
          value: g.cats.flatMap(c => c.roles.filter(id => isRole(id) && c.rk[id]).map(id => ({ _id: id, role: id, can: [...c.rk[id].can], add: c.rk[id].add.filter(isRole), del: c.rk[id].del.filter(isRole) }))),
          fields: [
            { key: 'role', label: 'Rang', type: 'select', options: all, value: all[0].value },
            { key: 'can', label: 'Rangs qu’il peut donner', type: 'choices', options: all, value: [] },
            { key: 'add', label: 'Rôles ajoutés avec ce rang', type: 'roles', maxItems: m.set.EXTRA, value: [], hint: 'Ils partent quand le membre quitte ce rang.' },
            { key: 'del', label: 'Rôles enlevés avec ce rang', type: 'roles', maxItems: m.set.EXTRA, value: [], hint: 'Ils ne reviennent pas tout seuls.' },
          ],
        }],
      }] : []), {
        id: 'rankaccess', group: 'Rangs', title: 'Accès généraux',
        desc: 'Le propriétaire du serveur, les administrateurs et les owners du bot ont déjà tous les droits.',
        fields: [...who('rk.all', 'Toutes les catégories', g.all, 'Peuvent utiliser /rank partout.'), ...who('rk.managers', 'Gérants', g.managers, 'Règlent aussi les catégories, les rôles et les accès.')],
      }, {
        id: 'rankopts', group: 'Rangs', title: 'Options et annonces',
        fields: [
          { key: 'rk.log', label: 'Salon des logs', type: 'channel', source: 'text', value: g.log },
          { key: 'rk.ann', label: 'Salon des annonces', type: 'channel', source: 'text', value: g.ann },
          { key: 'rk.annText', label: 'Texte des annonces', type: 'textarea', maxLength: 1000, value: g.annText, placeholder: m.ann.DEFAULT, hint: 'Variables : {membre}, {rang}, {categorie}, {serveur}' },
          { key: 'rk.dm', label: 'Prévenir le membre en message privé', type: 'bool', value: g.dm },
          { key: 'rk.reason', label: 'Raison obligatoire', type: 'bool', value: g.reason },
          { key: 'rk.hier', label: 'Respecter la hiérarchie', type: 'bool', value: g.hier, hint: 'Personne ne peut changer le rang de quelqu’un d’aussi haut que soi.' },
        ],
      }];
    },
    save(m, guild, v) {
      const g = m.store.get(guild.id);
      // Tout est vérifié avant de changer quoi que ce soit.
      if ('rk.cats' in v || 'rk.ranks' in v) {
        const cats = v['rk.cats'] || g.cats, names = cats.map(x => m.ranks.flat(x.name)), top = guild.members.me.roles.highest.position, used = new Map();
        const nom = id => `« ${guild.roles.cache.get(id)?.name || 'rôle supprimé'} »`, old = g.cats.flatMap(c => Object.entries(c.rk).map(([role, k]) => ({ role, ...k })));
        if (new Set(names).size !== names.length) throw fail(400, 'Deux catégories ont le même nom.');
        for (const x of cats) for (const id of x.roles) {
          if (used.has(id)) throw fail(400, `Le rôle ${nom(id)} est un rang deux fois : ${used.get(id).name} et ${x.name}.`);
          used.set(id, x);
        }
        const rules = (v['rk.ranks'] || old).filter(k => used.has(k.role)), before = new Set([...g.cats.flatMap(c => [...c.roles, ...c.base]), ...old.flatMap(k => [...k.add, ...k.del])]);
        if (new Set(rules.map(k => k.role)).size !== rules.length) throw fail(400, 'Le même rang est réglé deux fois.');
        for (const id of [...cats.flatMap(x => [...x.roles, ...x.base]), ...rules.flatMap(k => [...k.add, ...k.del])]) {
          const r = guild.roles.cache.get(id);
          if (r && !before.has(id) && (r.managed || r.position >= top)) throw fail(400, `Le bot ne peut pas donner ou enlever le rôle ${nom(id)}${r.managed ? ' : il appartient à un bot ou aux boosts' : ' : place le rôle du bot au-dessus'}.`);
        }
        const both = [...cats.flatMap(x => x.base), ...rules.flatMap(k => k.add)].find(id => used.has(id));
        if (both) throw fail(400, `Le rôle ${nom(both)} est déjà un rang : il ne peut pas être donné avec un autre.`);
        if (v['rk.ranks']) for (const k of rules) {
          const twice = k.del.find(id => k.add.includes(id) || used.get(k.role).base.includes(id)), own = k.del.find(id => used.get(k.role).roles.includes(id));
          if (twice) throw fail(400, `Avec le rang ${nom(k.role)}, le rôle ${nom(twice)} est à la fois donné et enlevé.`);
          if (own) throw fail(400, `Le rôle ${nom(own)} est un rang de la même catégorie : il est déjà remplacé tout seul.`);
        }
      }
      if ('rk.cats' in v) {
        const kept = new Set(v['rk.cats'].map(x => x._id));
        for (const c of [...g.cats]) if (!kept.has(c.id)) m.set.remove(guild.id, c);
        // Les noms d'abord mis de côté : deux catégories peuvent échanger le leur.
        for (const c of g.cats) c.name = `\u0000${c.id}`;
        const pairs = v['rk.cats'].map(x => { const c = g.cats.find(y => y.id === x._id); if (c) { m.set.rename(guild.id, c, x.name); m.set.describe(c, x.desc); return [c, x]; } return [m.set.create(guild.id, x.name, x.desc).c, x]; });
        g.cats = pairs.map(([c]) => c);
        // Tout ce qui part d'abord, pour qu'un rôle puisse changer de catégorie.
        for (const [c, x] of pairs) { for (const id of [...c.roles]) if (!x.roles.includes(id)) m.set.dropRole(guild.id, c, id); c.base = c.base.filter(id => x.base.includes(id)); }
        for (const [c, x] of pairs) {
          m.set.setRoles(guild, null, c, x.roles);
          m.set.setBase(guild, null, c, x.base);
          m.set.setAccess(guild, c, [...x.acc, ...x.users]);
          c.keep = x.keep;
          c.one = Boolean(x.one);
        }
      }
      if (v['rk.ranks']) for (const c of g.cats) for (const id of c.roles) {
        const k = v['rk.ranks'].find(x => x.role === id);
        m.set.edit(c, id, { add: k?.add || [], del: k?.del || [], can: (k?.can || []).filter(x => g.cats.some(y => y.roles.includes(x))) });
      }
      for (const key of ['all', 'managers']) {
        const r = v[`rk.${key}Roles`], u = v[`rk.${key}Users`];
        if (r || u) m.set.setPeople(guild, key, [...(r || g[key].filter(id => guild.roles.cache.has(id))), ...(u || g[key].filter(id => !guild.roles.cache.has(id)))]);
      }
      for (const key of ['log', 'ann', 'annText', 'dm', 'reason', 'hier']) if (`rk.${key}` in v) g[key] = v[`rk.${key}`];
      m.store.save();
      m.ann.refresh(guild);
    },
  },

  // ---------------------------------------------------------------- Voice Master
  'Voice Master': {
    load: dir => ({ db: req(dir, 'src/lib/db.js') }),
    sections(m, guild) {
      return [{
        id: 'tempvoc', title: 'Vocaux temporaires',
        desc: 'Quand un membre rejoint le salon générateur, un vocal à son nom est créé, puis supprimé quand il est vide.',
        fields: [{ key: 'generator', label: 'Salon vocal générateur', type: 'channel', source: 'voice', value: m.db.get().generators[guild.id] || null }],
      }];
    },
    save(m, guild, v) {
      if (!('generator' in v)) return;
      const data = m.db.get();
      if (v.generator) data.generators[guild.id] = v.generator;
      else delete data.generators[guild.id];
      m.db.save();
    },
  },
};

const hasGuildSettings = sub => Boolean(sub && !BLOCKED.has(sub.product) && (GUILD_ADAPTERS[sub.product] || panel.GUILD[sub.product]));
// Tous les bots (sauf BLOCKED) ont au moins leur profil Discord à régler.
const hasBotSettings = sub => Boolean(sub && !BLOCKED.has(sub.product));

// Rangement des sections dans le menu de la page du bot.
const GROUPS = { general: 'Général', logs: 'Général', levels: 'Communauté', warns: 'Protection', automod: 'Protection', raid: 'Protection', tempvoc: 'Vocaux', joinguard: 'Protection', join: 'Membres' };

function guildContext(sub, runner, gid) {
  if (!hasGuildSettings(sub)) throw fail(400, 'Ce bot n’a pas de réglages par serveur.');
  const adapter = GUILD_ADAPTERS[sub.product] || {};
  const more2 = panel.GUILD[sub.product] || {};
  const guild = guildOf(runner.get(sub.id), gid);
  const dir = runner.dirOf(sub);
  const m = adapter.load?.(dir) || {};
  const ctx = { sub, dir, get conf() { return guildconf.get(dir, gid); } };
  return { adapter, more: more2, m, guild, ctx };
}

// Réglages du bot, ses compléments, puis les commandes (communes à tous).
function guildSections({ adapter, more: more2, m, guild, ctx }) {
  return [...(adapter.sections?.(m, guild) || []), ...(more2.sections?.(m, guild, ctx) || []), ...panel.commonSections(ctx, guild)];
}

function getGuildSettings(sub, runner, gid) {
  const c = guildContext(sub, runner, gid);
  const { guild } = c;
  return {
    scope: 'guild',
    title: `Réglages · ${guild.name}`,
    guild: { id: guild.id, name: guild.name },
    sections: publicSections(guildSections(c)).map(s => ({ ...s, group: s.group || GROUPS[s.id] || (s.id.startsWith('mod-') ? 'Protection' : 'Réglages') })),
    channels: Object.fromEntries(Object.entries(CHANNEL_SOURCES).map(([k, types]) => [k, channelsOf(guild, types)])),
    roles: rolesOf(guild),
  };
}

async function applyGuildSettings(sub, runner, gid, body) {
  const c = guildContext(sub, runner, gid);
  const { adapter, m, guild, ctx } = c;
  const sections = guildSections(c);
  const values = cleanValues(sections, body?.values, guild);
  const keys = Object.keys(values);
  if (keys.length) {
    panel.checkCommon(values);
    c.more.check?.(m, guild, values, ctx);
    await adapter.save?.(m, guild, values);
    await c.more.save?.(m, guild, values, ctx);
    panel.saveConf(ctx.dir, guild.id, values);
  }
  const labels = new Map();
  for (const s of sections) for (const f of s.fields) labels.set(f.key, s.fields.length > 1 && s.id.startsWith('mod-') ? `${s.title} : ${f.label}` : f.label);
  return { guild, changed: keys.map(k => labels.get(k) || k) };
}

// Bouton d'une section (ex. envoyer le panneau de tickets).
async function runGuildAction(sub, runner, gid, id) {
  const { adapter, more: more2, m, guild, ctx } = guildContext(sub, runner, gid);
  if (more2.action && (!more2.actions || more2.actions.includes(String(id)))) return { guild, message: await more2.action(m, guild, String(id || ''), ctx) };
  if (adapter.action) return { guild, message: await adapter.action(m, guild, String(id || '')) };
  if (!m.x) throw fail(404, 'Action inconnue.');
  return { guild, message: await extras.action(m.x, guild, String(id || '')) };
}

module.exports = {
  BLOCKED, cleanValues, publicSections, runGuildAction, hasGuildSettings, hasBotSettings,
  getBotSettings, applyBotSettings, getGuildSettings, applyGuildSettings,
};
