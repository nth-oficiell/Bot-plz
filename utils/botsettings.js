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
const VOICE_TYPES = [2];

function guildOf(client, gid) {
  const g = client?.guilds?.cache?.get(String(gid));
  if (!g) throw fail(404, 'Le bot doit être en ligne et présent sur ce serveur.');
  return g;
}

function channelsOf(guild, types) {
  return [...guild.channels.cache.values()]
    .filter(c => types.includes(c.type))
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map(c => ({ id: c.id, name: c.name }));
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
    if (!Number.isFinite(n) || !Number.isInteger(n)) throw fail(400, `« ${field.label} » doit être un nombre entier.`);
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
    if (!raw) return null;
    const id = String(raw);
    const types = field.source === 'voice' ? VOICE_TYPES : TEXT_TYPES;
    const ch = guild?.channels?.cache?.get(id);
    if (!ch || !types.includes(ch.type)) throw fail(400, `« ${field.label} » : salon introuvable.`);
    return id;
  }
  if (t === 'role') {
    if (!raw) return null;
    const id = String(raw);
    if (!guild?.roles?.cache?.has(id) || id === guild.id) throw fail(400, `« ${field.label} » : rôle introuvable.`);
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

// Garde seulement les champs connus, valides et réellement modifiés.
// Un secret laissé vide ne change pas.
function cleanValues(sections, values, guild) {
  const out = {};
  const v = values && typeof values === 'object' ? values : {};
  for (const s of sections) {
    for (const f of s.fields) {
      if (f.readOnly || !(f.key in v)) continue;
      if (f.type === 'secret' && !String(v[f.key] ?? '').trim()) continue;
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
  lavalinkHost: { label: 'Hôte Lavalink', type: 'text', maxLength: 200, restart: true },
  lavalinkPort: { label: 'Port Lavalink', type: 'number', min: 1, max: 65535, restart: true },
  lavalinkPassword: { label: 'Mot de passe Lavalink', type: 'secret', restart: true, hint: 'Laisse vide pour garder la valeur actuelle.' },
  lavalinkSecure: { label: 'Lavalink en HTTPS (secure)', type: 'bool', restart: true },
  // Touchent la machine qui héberge le manager : réservés aux owners.
  port: { label: 'Port du serveur web', type: 'number', min: 1, max: 65535, ownerOnly: true, restart: true },
  tlsCert: { label: 'Fichier du certificat TLS', type: 'text', maxLength: 300, ownerOnly: true, restart: true },
  tlsKey: { label: 'Fichier de la clé TLS', type: 'text', maxLength: 300, ownerOnly: true, restart: true },
};
const BOT_SKIP = new Set(['allowedProducts']);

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
  const alerts = {
    id: 'alerts', title: 'Alertes',
    desc: 'Un MP au propriétaire du bot quand il tombe hors ligne, puis quand il repart.',
    fields: [{ key: 'alertDm', label: 'Me prévenir en MP si le bot s’arrête', type: 'bool', value: sub.alertDm !== false }],
  };
  if (!keys.length) return [alerts];
  let cfg = {};
  // Bot jamais démarré : pas encore de config.js, on ne montre que les alertes.
  try { cfg = readCopyConfig(sub, runner).cfg; } catch { return [alerts]; }
  const fields = keys.map(key => {
    const meta = BOT_FIELDS[key] || { label: key, type: typeof defaults[key] === 'number' ? 'number' : typeof defaults[key] === 'boolean' ? 'bool' : 'text', maxLength: 500 };
    const value = cfg[key] !== undefined ? cfg[key] : defaults[key];
    return { key, ...meta, value, readOnly: Boolean(meta.ownerOnly && !isOwner) };
  });
  return [{ id: 'bot', title: 'Configuration du bot', desc: 'Valable sur tous les serveurs de ce bot.', fields }, alerts];
}

function getBotSettings(sub, runner, isOwner) {
  const sections = botSections(sub, runner, isOwner);
  if (!sections.length) throw fail(400, 'Ce bot n’a pas de configuration réglable ici.');
  return { scope: 'bot', title: `Configuration · ${sub.product}`, sections: publicSections(sections) };
}

function applyBotSettings(sub, runner, isOwner, body) {
  const sections = botSections(sub, runner, isOwner);
  if (!sections.length) throw fail(400, 'Ce bot n’a pas de configuration réglable ici.');
  const values = cleanValues(sections, body?.values, null);
  const changed = [];
  if ('alertDm' in values) {
    const on = Boolean(values.alertDm);
    delete values.alertDm;
    if ((sub.alertDm !== false) !== on) {
      sub.alertDm = on;
      require('./db').save();
      changed.push('Alertes en MP');
    }
  }
  const keys = Object.keys(values);
  if (!keys.length) return { changed, restart: false };
  const { file, cfg } = readCopyConfig(sub, runner);
  const next = { ...cfg, ...values };
  const content = `// Fichier genere automatiquement par le bot manager.\nmodule.exports = ${JSON.stringify(next, null, 2)};\n`;
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
  const byKey = Object.fromEntries(sections[0].fields.map(f => [f.key, f]));
  return {
    changed: [...changed, ...keys.map(k => byKey[k]?.label || k)],
    restart: keys.some(k => byKey[k]?.restart),
  };
}

// ------------------------------------------------------------------ réglages par serveur

function req(dir, rel) {
  const file = path.join(dir, rel);
  if (!fs.existsSync(file)) throw fail(409, 'Cette copie du bot est trop ancienne : clique sur « Mettre à jour » puis réessaie.');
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

const GUILD_ADAPTERS = {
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
          id: 'general', title: 'Général',
          fields: [
            { key: 'prefix', label: 'Préfixe sur ce serveur', type: 'text', maxLength: 5, noSpace: true, value: m.store.peek(gid, 'prefix')?.value || '', placeholder: 'Vide = préfixe du bot' },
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
            { key: 'leave.message', label: 'Texte du message de départ', type: 'textarea', maxLength: 1500, value: leave.message || '', hint: 'Variables : (user.displayname), (user.mention), (server.name)…' },
          ],
        },
      ];
    },
    save(m, guild, v) {
      const gid = guild.id;
      if ('prefix' in v) m.store.set(gid, 'prefix', { ...(m.store.peek(gid, 'prefix') || {}), value: v.prefix || null });
      if (m.levels && Object.keys(v).some(k => k.startsWith('lv.'))) {
        const cur = m.levels.config(gid);
        const patch = {};
        for (const k of ['enabled', 'xpMin', 'xpMax', 'cooldown', 'message']) if (`lv.${k}` in v) patch[k] = v[`lv.${k}`];
        if (patch.message === '') patch.message = m.levels.DEFAULT_MESSAGE;
        const announce = 'lv.announce' in v ? v['lv.announce'] : cur.channelId !== 'off';
        const ch = 'lv.channelId' in v ? v['lv.channelId'] : (cur.channelId === 'off' ? null : cur.channelId);
        patch.channelId = announce ? (ch || null) : 'off';
        m.levels.setConfig(gid, patch);
      }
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
  // Le reste de ses réglages est dans son propre modal (utils/gestionpanel.js).
  'Gestion V4': {
    load: dir => ({ ws: req(dir, 'src/warnsanctions.js') }),
    sections: (m, guild) => warnSections(m.ws, guild.id),
    save: (m, guild, v) => saveWarns(m.ws, guild.id, v),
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
        id: 'next', title: 'Prochain giveaway',
        desc: 'Ces réglages servent au prochain giveaway lancé avec la commande giveaway sur Discord.',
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
      if ('boostersOnly' in v) s.boostersOnly = v.boostersOnly;
      m.store.save();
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

const hasGuildSettings = sub => Boolean(sub && !BLOCKED.has(sub.product) && GUILD_ADAPTERS[sub.product]);
const hasBotSettings = (sub, runner) => {
  // Toujours vrai hors bots bloques : la section « Alertes » existe pour tous les bots.
  return Boolean(sub && !BLOCKED.has(sub.product));
};

function guildContext(sub, runner, gid) {
  if (!hasGuildSettings(sub)) throw fail(400, 'Ce bot n’a pas de réglages par serveur.');
  const adapter = GUILD_ADAPTERS[sub.product];
  const m = adapter.load(runner.dirOf(sub));
  const guild = guildOf(runner.get(sub.id), gid);
  return { adapter, m, guild };
}

function getGuildSettings(sub, runner, gid) {
  const { adapter, m, guild } = guildContext(sub, runner, gid);
  return {
    scope: 'guild',
    title: `Réglages · ${guild.name}`,
    guild: { id: guild.id, name: guild.name },
    sections: publicSections(adapter.sections(m, guild)),
    channels: { text: channelsOf(guild, TEXT_TYPES), voice: channelsOf(guild, VOICE_TYPES) },
    roles: rolesOf(guild),
  };
}

function applyGuildSettings(sub, runner, gid, body) {
  const { adapter, m, guild } = guildContext(sub, runner, gid);
  const sections = adapter.sections(m, guild);
  const values = cleanValues(sections, body?.values, guild);
  const keys = Object.keys(values);
  if (keys.length) adapter.save(m, guild, values);
  const labels = new Map();
  for (const s of sections) for (const f of s.fields) labels.set(f.key, s.fields.length > 1 && s.id.startsWith('mod-') ? `${s.title} : ${f.label}` : f.label);
  return { guild, changed: keys.map(k => labels.get(k) || k) };
}

module.exports = {
  BLOCKED, hasGuildSettings, hasBotSettings,
  getBotSettings, applyBotSettings, getGuildSettings, applyGuildSettings,
};
