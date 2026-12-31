const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Client, GatewayIntentBits, Partials, ActivityType, Events } = require('discord.js');
const botconfig = require('./botconfig');
const products = require('./products');
const store = require('./store');
const op = require('./op');
const ui = require('./ui');

const dataDir = botconfig.dataDir();
const buyersDir = path.join(dataDir, 'buyers');
const running = new Map();
// Registre partage du manager principal : les bots perso sont bannis par /bl et re-bannis a la reconnexion.
const clientRegistry = (globalThis.__glowBotClients ??= new Map());
function clientKey(id) {
  return `mgr:${botconfig.get().subId || '0'}:${Number(id)}`;
}
function registerClient(sub, client) {
  try {
    clientRegistry.set(clientKey(sub.id), client);
    globalThis.__glowBlacklist?.attach?.(client);
  } catch {}
}
function unregisterClient(id, client) {
  try {
    const key = clientKey(id);
    if (!client || clientRegistry.get(key) === client) clientRegistry.delete(key);
  } catch {}
}
// Numero de demarrage par bot : un stop() ou un demarrage plus recent invalide les demarrages en cours
// (evite deux clients connectes pour le meme bot, donc des reponses en double).
const generations = new Map();
const cancels = new Map();
const metaCache = new Map();
// Intervalle de verification des modeles du manager principal (copies des bots donnes).
const TEMPLATE_CHECK_MS = 10000;
// Derniere empreinte du modele appliquee aux copies, par produit.
const templateHashes = new Map();
let templatesSyncing = false;
// Vrai dès que le bot Manager est arrêté : plus aucun bot client ne démarre.
let closed = false;

function templateDir(product) {
  return products.templateDir(product);
}

function metaOf(product) {
  if (metaCache.has(product)) return metaCache.get(product);
  let meta = {};
  const dir = templateDir(product);
  if (dir) {
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'product.json'), 'utf8')); } catch {}
  }
  if (meta && Object.keys(meta).length) metaCache.set(product, meta);
  return meta;
}

function dirOf(sub) {
  return path.join(buyersDir, String(sub.id));
}

function hasTemplateConfig(product) {
  const dir = templateDir(product);
  return !!(dir && fs.existsSync(path.join(dir, 'config.js')));
}

function writeConfig(sub) {
  const dst = dirOf(sub);
  if (!fs.existsSync(dst) || hasTemplateConfig(sub.product)) return;
  const f = path.join(dst, 'config.js');
  const meta = metaOf(sub.product);
  let prev = {};
  if (fs.existsSync(f)) {
    try { delete require.cache[require.resolve(f)]; prev = require(f); } catch {}
  }
  const defaults = meta.defaults || {};
  const cfg = {
    ...defaults,
    ...Object.fromEntries(Object.keys(defaults).filter(k => prev[k] !== undefined).map(k => [k, prev[k]])),
    token: sub.token,
    ownerId: sub.ownerId,
    subId: sub.id,
    orderId: sub.orderId || null,
    product: sub.product,
    noSupport: true, // bot perso : pas de bouton ni de commande support Glow Bots
    expiresAt: sub.expiresAt,
    status: sub.status,
    intents: meta.intents || prev.intents || ['Guilds'],
    partials: meta.partials || prev.partials || []
  };
  const content = `// Fichier genere automatiquement par le bot Manager.\nmodule.exports = ${JSON.stringify(cfg, null, 2)};\n`;
  try { if (fs.readFileSync(f, 'utf8') === content) return; } catch {}
  fs.writeFileSync(f, content);
}

// Verifie que le produit est autorise, puis copie (ou met a jour) le modele dans data/buyers/<id>.
// Le dossier data/ du bot client et son config.js sont conserves.
function install(sub) {
  if (!products.isAllowed(sub.product)) throw new Error('Produit non autorisé par le manager principal.');
  const src = templateDir(sub.product);
  if (!src) throw new Error(`Modèle introuvable : ${sub.product}`);
  const dst = dirOf(sub);
  fs.mkdirSync(buyersDir, { recursive: true });
  if (!fs.existsSync(dst)) {
    fs.cpSync(src, dst, { recursive: true, filter: p => !p.split(path.sep).includes('node_modules') });
  } else {
    for (const e of fs.readdirSync(dst)) {
      if (e === 'data' || e === 'node_modules' || e === 'config.js') continue;
      fs.rmSync(path.join(dst, e), { recursive: true, force: true });
    }
    for (const e of fs.readdirSync(src)) {
      if (e === 'node_modules' || e === 'data' || e === 'config.js') continue;
      fs.cpSync(path.join(src, e), path.join(dst, e), { recursive: true });
    }
  }
  const srcCfg = path.join(src, 'config.js');
  const dstCfg = path.join(dst, 'config.js');
  if (fs.existsSync(srcCfg) && !fs.existsSync(dstCfg)) fs.copyFileSync(srcCfg, dstCfg);
  stripAds(dst, sub.product);
  writeConfig(sub);
  return dst;
}

// Retire la marque et les liens de support Glow Bots des copies donnees par un manager payant.
// Les pieds de page Glow Bots sont remplaces par le nom du produit ; la structure reste intacte.
function stripAds(dir, product) {
  const brand = String(product || 'Bot');
  for (const rel of templateFiles(dir)) {
    if (!rel.endsWith('.js')) continue;
    const file = path.join(dir, ...rel.split('/'));
    let src;
    try { src = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const next = src
      .replace(/Glow Bots • Gestion/g, () => brand)
      .replace(/© Glow Bots/g, () => brand)
      .replace(/Glow Bots/g, () => brand)
      .replace(/https:\/\/discord\.gg\/(?:qc66WNmGfx|glowbots)/g, 'https://discord.com');
    if (next !== src) fs.writeFileSync(file, next);
  }
}

function loadFrom(dir) {
  globalThis.__glowFast?.flushData();
  for (const k of Object.keys(require.cache)) if (k.startsWith(dir + path.sep)) delete require.cache[k];
  const commands = new Map();
  const events = [];
  const load = (sub, fn) => {
    const d = path.join(dir, sub);
    if (fs.existsSync(d)) for (const f of fs.readdirSync(d).filter(f => f.endsWith('.js'))) fn(require(path.join(d, f)));
  };
  load('commands', c => { if (c?.data && c?.execute) commands.set(c.data.name, c); });
  load('events', e => { if (e?.name && e?.execute) events.push(e); });
  const cfgFile = path.join(dir, 'config.js');
  const botCfg = fs.existsSync(cfgFile) ? require(cfgFile) : {};
  return { commands, events, botCfg };
}

function applyStatus(client, sub) {
  if (!client?.user) return;
  const st = sub.status || { type: 'Playing', text: '', presence: 'online' };
  client.user.setPresence({
    status: st.presence || 'online',
    activities: st.text ? [{ name: st.text, type: ActivityType[st.type] ?? ActivityType.Playing }] : []
  });
}

function tokenError(sub) {
  const token = sub?.token || '';
  if (!token) return 'Aucun token.';
  if (token === botconfig.get().token) return 'Ce token est déjà utilisé.';
  if (store.list().some(s => s.id !== sub.id && s.token === token)) return 'Ce token est déjà utilisé.';
  return null;
}

function nextGen(id) {
  const g = (generations.get(id) || 0) + 1;
  generations.set(id, g);
  return g;
}

function cancelPending(id) {
  const cancel = cancels.get(id);
  if (!cancel) return;
  cancels.delete(id);
  try { cancel(new Error('demarrage annule')); } catch {}
}

function killClient(client) {
  if (!client) return;
  try {
    const p = client.destroy?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

async function start(sub) {
  if (!sub) return { ok: false, error: 'Bot introuvable.' };
  if (closed) return { ok: false, superseded: true, error: 'Le manager est arrêté.' };
  const id = Number(sub.id);
  stop(id);
  if (!sub.token) return { ok: false, error: 'Aucun token.' };
  if (Number(sub.expiresAt) && Number(sub.expiresAt) <= Date.now()) return { ok: false, error: 'Abonnement expiré.' };
  if (!products.isAllowed(sub.product)) return { ok: false, error: 'Produit non autorisé par le manager principal.' };
  const conflict = tokenError(sub);
  if (conflict) return { ok: false, error: conflict };
  const gen = nextGen(id);
  let cancelStart;
  const cancelled = new Promise((_, reject) => { cancelStart = reject; });
  cancelled.catch(() => {});
  cancels.set(id, cancelStart);
  const supersededError = { ok: false, superseded: true, error: 'Démarrage remplacé par un autre.' };
  const isCurrent = () => !closed && generations.get(id) === gen;
  let client;
  let readyTimer = null;
  const drop = () => {
    if (running.get(id) === client) running.delete(id);
    unregisterClient(id, client);
    killClient(client);
  };
  try {
    const dir = install(sub);
    if (!templateHashes.has(sub.product)) {
      const hash = templateHash(sub.product);
      if (hash) templateHashes.set(sub.product, hash);
    }
    const { commands, events, botCfg } = loadFrom(dir);
    const intents = await op.adaptIntents(sub.token, (botCfg.intents || ['Guilds']).map(n => (typeof n === 'string' ? GatewayIntentBits[n] : n)).filter(n => n !== undefined));
    if (!isCurrent()) return supersededError;
    const partials = (botCfg.partials || []).map(n => (typeof n === 'string' ? Partials[n] : n)).filter(n => n !== undefined);
    client = new Client({ intents, partials, ...globalThis.__glowFast?.options?.() }); // moins de messages gardés en mémoire
    globalThis.__glowFast?.track?.(client);
    globalThis.__glowFast?.attach(client); // connexions gardées ouvertes (fourni par le manager principal)
    // Suivi immediat : un stop() ou un nouveau start() peut l'arreter pendant la connexion.
    running.set(id, client);
    registerClient(sub, client);
    client.commands = commands;
    client.on(Events.Error, e => console.error(`[manager][bot ${sub.id}] erreur client :`, e));

    client.on(Events.InteractionCreate, async i => {
      try {
        if (i.isChatInputCommand()) {
          const c = commands.get(i.commandName);
          if (c) await c.execute(i, client, sub);
        } else if (i.isAutocomplete()) {
          const c = commands.get(i.commandName);
          if (c?.autocomplete) await c.autocomplete(i, client, sub);
        }
      } catch (e) {
        // Interaction expiree (10062) : rien a repondre.
        if (e?.code === 10062) return console.error(`[manager][bot ${sub.id}] interaction expirée (10062)`);
        console.error(`[manager][bot ${sub.id}]`, e);
        // Réponse claire fournie par le manager principal, même quand « réfléchit… » est déjà affiché.
        if (globalThis.__glowAnswer) await globalThis.__glowAnswer(i, e);
        else if (i.isRepliable() && !i.replied && !i.deferred) await i.reply(ui.payload({ title: 'Action impossible', body: 'Une erreur est survenue, réessaie dans un instant.', ephemeral: true })).catch(() => {});
      }
    });

    for (const e of events) {
      client[e.once ? 'once' : 'on'](e.name, (...a) => {
        Promise.resolve().then(() => e.execute(...a, client, sub)).catch(err => {
          if (err?.code === 10062) return console.error(`[manager][bot ${sub.id}] interaction expirée (10062)`);
          console.error(`[manager][bot ${sub.id}] ${e.name} :`, err);
        });
      });
    }

    const ready = new Promise((res, rej) => {
      readyTimer = setTimeout(() => rej(new Error('Délai de connexion dépassé.')), 30000);
      if (readyTimer.unref) readyTimer.unref();
      client.once(Events.ClientReady, () => { clearTimeout(readyTimer); res(); });
    });
    ready.catch(() => {});
    const loginTask = (async () => {
      await client.login(sub.token);
      if (!client.isReady?.()) await ready;
    })();
    loginTask.catch(() => {});
    try {
      await Promise.race([loginTask, cancelled]);
    } finally {
      clearTimeout(readyTimer);
    }
    if (!isCurrent()) {
      drop();
      return supersededError;
    }

    const name = client.user.username;
    const appId = client.user.id;
    if (sub.name !== name || sub.appId !== appId) {
      sub.name = name;
      sub.appId = appId;
      store.save();
    }
    applyStatus(client, sub);

    // N'enregistre les commandes que si elles ont change.
    try {
      const publish = globalThis.__glowFast?.publish; // fourni par le manager principal
      if (publish) await publish(client, commands, { current: isCurrent });
      else await client.application.commands.set([...commands.values()].map(c => c.data.toJSON()));
    } catch (e) {
      console.error(`[manager][bot ${sub.id}] commandes :`, e);
    }
    if (!isCurrent()) {
      drop();
      return supersededError;
    }

    running.set(id, client);
    return { ok: true, name: sub.name };
  } catch (e) {
    try { clearTimeout(readyTimer); } catch {}
    drop();
    if (!isCurrent()) return supersededError;
    const msg = /disallowed intents/i.test(e.message)
      ? 'Intents privilégiés non activés : active Server Members Intent et Message Content Intent sur le Developer Portal du bot.'
      : /token/i.test(e.message) ? 'Token invalide.' : e.message;
    return { ok: false, error: msg };
  } finally {
    if (cancels.get(id) === cancelStart) cancels.delete(id);
  }
}

function stop(id) {
  const key = Number(id);
  nextGen(key);
  cancelPending(key);
  globalThis.__glowFast?.flushData(); // données en attente d'écriture
  const c = running.get(key);
  if (c) {
    unregisterClient(key, c);
    killClient(c);
    running.delete(key);
  }
}

function stopAll() {
  closed = true;
  for (const id of [...running.keys()]) stop(id);
}

async function startAll() {
  const list = store.list().filter(s => s.token && !s.disabled && !(Number(s.expiresAt) && Number(s.expiresAt) <= Date.now()) && products.isAllowed(s.product));
  // Plusieurs bots à la fois : chacun a son propre token, donc ses propres limites Discord.
  await Promise.all(Array.from({ length: Math.min(6, list.length) }, async () => {
    while (list.length && !closed) {
      const s = list.shift();
      const r = await start(s).catch(e => ({ ok: false, error: e.message }));
      if (!r.ok && !r.superseded) console.log(`[manager][bot ${s.id}] ${r.error}`);
      await new Promise(r => setImmediate(r)); // laisse les autres bots répondre entre deux
    }
  }));
}

// Arrete les bots expires, desactives ou dont le produit n'est plus autorise.
function sweep() {
  for (const id of [...running.keys()]) {
    const sub = store.find(id);
    if (!sub || sub.disabled || (Number(sub.expiresAt) && Number(sub.expiresAt) <= Date.now()) || !products.isAllowed(sub.product)) {
      stop(id);
    }
  }
}

// Liste les fichiers d'un modele qui sont copies dans les bots donnes.
// Exclut data/, node_modules/ et config.js (le config.js du bot client est genere).
function templateFiles(dir, base = '', out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    if (!base && (entry.name === 'data' || entry.name === 'config.js')) continue;
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) templateFiles(full, rel, out);
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

// Empreinte du contenu du modele : change des qu'un fichier est modifie, ajoute ou supprime.
function templateHash(product) {
  const dir = templateDir(product);
  if (!dir) return null;
  try {
    const files = templateFiles(dir).sort();
    const h = crypto.createHash('sha1');
    for (const rel of files) {
      h.update(rel);
      h.update('\0');
      try { h.update(fs.readFileSync(path.join(dir, ...rel.split('/')))); } catch {}
      h.update('\0');
    }
    return h.digest('hex');
  } catch {
    return null;
  }
}

function existingCopies() {
  return store.list().filter(s => {
    try { return products.isAllowed(s.product) && fs.existsSync(dirOf(s)); } catch { return false; }
  });
}

// Quand un modele change dans le manager principal, met a jour les copies des bots donnes
// et redemarre les bots concernes qui tournent. Sans redemarrage manuel du bot Manager.
async function syncTemplates({ force = false } = {}) {
  if (templatesSyncing) return { refreshed: 0, restarted: 0 };
  templatesSyncing = true;
  let refreshed = 0;
  let restarted = 0;
  try {
    const byProduct = new Map();
    for (const sub of existingCopies()) {
      const list = byProduct.get(sub.product);
      if (list) list.push(sub);
      else byProduct.set(sub.product, [sub]);
    }
    for (const [product, list] of byProduct) {
      const hash = templateHash(product);
      if (!hash) continue;
      if (!force && templateHashes.get(product) === hash) continue;
      let failed = false;
      for (const sub of list) {
        const wasRunning = running.has(Number(sub.id));
        try {
          install(sub);
          refreshed++;
        } catch (e) {
          failed = true;
          console.error(`[manager][bot ${sub.id}] mise à jour du modèle impossible :`, e.message);
          continue;
        }
        if (wasRunning) {
          const r = await start(sub);
          if (r.ok) restarted++;
          else console.error(`[manager][bot ${sub.id}] redémarrage après mise à jour impossible : ${r.error}`);
          await new Promise(res => setTimeout(res, 250));
        }
      }
      if (!failed) templateHashes.set(product, hash);
    }
  } finally {
    templatesSyncing = false;
  }
  return { refreshed, restarted };
}

function removeDir(id) {
  stop(id);
  try { fs.rmSync(path.join(buyersDir, String(id)), { recursive: true, force: true }); } catch {}
}

module.exports = {
  metaOf, dirOf, writeConfig, install, tokenError,
  start, stop, stopAll, startAll, sweep, removeDir,
  syncTemplates, templateHash, TEMPLATE_CHECK_MS,
  isRunning: id => running.has(Number(id)), get: id => running.get(Number(id))
};
