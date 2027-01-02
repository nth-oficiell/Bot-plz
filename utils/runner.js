const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const { Client, GatewayIntentBits, Partials, ActivityType, Events, ContainerBuilder, TextDisplayBuilder, MessageFlags } = require('discord.js');
const { data, save } = require('./db');
const errorlog = require('./errorlog');
const explain = require('./explain');
require('./ia');
require('./secur');
const vitesse = require('./vitesse');
const config = require('../config');
const op = require('./op');
const blacklist = require('./blacklist');
const guildstats = require('./guildstats');
const guildconf = require('./guildconf');
const memory = require('./memory');

const root = path.join(__dirname, '..');
const botsDir = path.join(root, config.botsFolder);
// Delai max pour demarrer un bot (REST + WebSocket + ClientReady).
const LOGIN_TIMEOUT_MS = 30000;
const buyerDir = path.join(root, config.buyerFolder || 'Buyer');
const running = new Map();
// Numero de demarrage par bot : stop() et chaque nouveau start() invalident les demarrages en cours.
// Sans ca, deux start() simultanes (ex. /restartall pendant le demarrage du manager) laissaient
// deux clients connectes pour le meme bot : le bot repondait alors deux fois a chaque commande.
const generations = new Map();
const cancels = new Map();
// setInterval lancés par chaque démarrage : ils s'arrêtent avec lui. Sinon l'ancien bot continuait à tourner
// après un redémarrage et réécrivait les données du nouveau avec les siennes.
const timers = new Map();
const scope = new AsyncLocalStorage();
const nodeInterval = globalThis.setInterval;
globalThis.setInterval = (...a) => {
  const t = nodeInterval(...a);
  const box = scope.getStore();
  if (box?.stopped) clearInterval(t);
  else if (box) {
    for (const x of box.list) if (x._destroyed) box.list.delete(x);
    box.list.add(t);
  }
  return t;
};
function clearTimers(id) {
  const box = timers.get(id);
  if (!box) return;
  timers.delete(id);
  box.stopped = true;
  for (const t of box.list) clearInterval(t);
}
const SUPPORT_MESSAGE = 'Serveur support : https://discord.gg/glowbots';
const container = content => ({
  components: [new ContainerBuilder().addTextDisplayComponents(new TextDisplayBuilder().setContent(content))],
  flags: MessageFlags.IsComponentsV2,
  allowedMentions: { parse: [] },
});

// Type de bot arrêté par /maintenancebot : rien ne doit le relancer avant la fin (surveillance, /sync, /restartall...).
const inMaintenance = sub => Boolean(sub.maintenance && data.productMaintenance?.[sub.product]);

// Produit retiré : son dossier n'existe plus. Ses bots restent éteints, leurs données sont gardées.
// Sans aucun dossier de bots, c'est une installation cassée et pas un retrait : les erreurs restent.
const retired = product => fs.existsSync(botsDir) && !fs.existsSync(path.join(botsDir, product, 'product.json'));
const RETIRED = 'Ce bot n’est plus proposé.';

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

// Ne jamais attendre destroy() : si la WebSocket est bloquee, ca figerait l'appelant.
function killClient(client) {
  if (!client) return;
  try {
    const p = client.destroy?.();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

// Envoie le message de support une seule fois par personne et par bot, avant sa premiere commande.
// Les bots perso (Gestion, Voice Master, Blacklist, Sanction, Shield, Giveaway, Stats), le produit
// Manager et les bots qu'il donne n'affichent aucune pub de support.
const NO_SUPPORT = new Set(['Manager', 'Gestion', 'Gestion publique', 'Voice Master', 'Blacklist', 'Sanction', 'Shield', 'Giveaway', 'Stats']);
async function sendSupportOnce(sub, user, channel, interaction) {
  if (!sub || NO_SUPPORT.has(sub.product) || !user?.id) return false;
  try {
    data.supportSeen ??= {};
    const seen = (data.supportSeen[String(sub.id)] ??= {});
    if (seen[user.id]) return false;
    seen[user.id] = Date.now();
    save();
  } catch { return false; }
  const payload = container(SUPPORT_MESSAGE);
  const ch = channel || interaction?.channel || null;
  if (ch && typeof ch.send === 'function') {
    try { await ch.send(payload); return true; } catch {}
  }
  if (typeof user.send === 'function') {
    try { await user.send(payload); return true; } catch {}
  }
  return false;
}

// Toujours relire product.json : apres /sync, les intents et partials peuvent changer
// et doivent etre recopies dans config.js du bot au prochain demarrage.
const metaOf = product => {
  try { return JSON.parse(fs.readFileSync(path.join(botsDir, product, 'product.json'), 'utf8')); } catch { return {}; }
};
const dirOf = sub => path.join(buyerDir, String(sub.id));
const templateHasConfig = sub => fs.existsSync(path.join(botsDir, sub.product, 'config.js'));

function writeConfig(sub) {
  const dst = dirOf(sub);
  if (!fs.existsSync(dst) || templateHasConfig(sub)) return;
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
    orderId: sub.orderId,
    product: sub.product,
    expiresAt: sub.expiresAt,
    status: sub.status,
    intents: meta.intents || prev.intents || ['Guilds'],
    partials: meta.partials || prev.partials || []
  };
  // Lien support : toujours celui du modele, une valeur modifiee avant est remise a zero.
  if ('support' in defaults) cfg.support = defaults.support;
  // Produit Manager : liste des bots autorises par le proprietaire du manager principal.
  if (Array.isArray(sub.allowedProducts)) cfg.allowedProducts = sub.allowedProducts;
  const content = `// Fichier genere automatiquement par le bot manager.\nmodule.exports = ${JSON.stringify(cfg, null, 2)};\n`;
  // N'ecrit le fichier que s'il a reellement change.
  try { if (fs.readFileSync(f, 'utf8') === content) return; } catch {}
  fs.writeFileSync(f, content);
}

function install(sub) {
  const src = path.join(botsDir, sub.product);
  const dst = dirOf(sub);
  if (!fs.existsSync(src)) throw new Error(`Dossier du bot introuvable : ${sub.product}`);
  if (!fs.existsSync(dst)) {
    fs.mkdirSync(buyerDir, { recursive: true });
    fs.cpSync(src, dst, { recursive: true, filter: p => !p.split(path.sep).includes('node_modules') });
  } else repairMissing(src, dst);
  writeConfig(sub);
  return dst;
}

// Remet les fichiers du modele absents de la copie (copie coupee en plein milieu, fichier efface
// a la main). Ne touche jamais un fichier deja present, ni data/ ni node_modules.
function repairMissing(src, dst) {
  const walk = (rel = '') => {
    for (const e of fs.readdirSync(path.join(src, rel), { withFileTypes: true })) {
      if (!rel && (e.name === 'node_modules' || e.name === 'data')) continue;
      const r = path.join(rel, e.name);
      const to = path.join(dst, r);
      if (e.isDirectory()) { fs.mkdirSync(to, { recursive: true }); walk(r); }
      else if (!fs.existsSync(to)) fs.copyFileSync(path.join(src, r), to);
    }
  };
  walk();
}

// `known` : empreintes déjà calculées, pour ne pas relire le même modèle à chaque copie.
function snapshot(dir, known) {
  if (known?.has(dir)) return known.get(dir);
  const out = {};
  const walk = (d, rel = '') => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!rel && (e.name === 'node_modules' || e.name === 'data')) continue;
      const p = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else out[r] = crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  known?.set(dir, out);
  return out;
}

function diffSnapshots(from, to, generated) {
  const skip = f => generated && f === 'config.js';
  return {
    added: Object.keys(from).filter(f => !(f in to) && !skip(f)),
    removed: Object.keys(to).filter(f => !(f in from) && !skip(f)),
    changed: Object.keys(from).filter(f => f in to && from[f] !== to[f] && !skip(f)),
  };
}

// Compare le modele du bot (bots/<produit>) avec la copie du client sans rien modifier.
function sourceDiff(sub, known) {
  const src = path.join(botsDir, sub.product);
  const dst = dirOf(sub);
  if (!fs.existsSync(src)) throw new Error(`Dossier du bot introuvable : ${sub.product}`);
  if (!fs.existsSync(dst)) return { missing: true, added: [], removed: [], changed: [] };
  return { missing: false, ...diffSnapshots(snapshot(src, known), snapshot(dst), !templateHasConfig(sub)) };
}

function refreshSource(sub) {
  const src = path.join(botsDir, sub.product);
  const dst = dirOf(sub);
  if (!fs.existsSync(src)) throw new Error(`Dossier du bot introuvable : ${sub.product}`);
  const before = snapshot(dst);
  fs.mkdirSync(buyerDir, { recursive: true });
  // Copie complete a cote d'abord : si elle echoue (disque plein...), la copie du client reste intacte.
  const stage = `${dst}.maj`;
  fs.rmSync(stage, { recursive: true, force: true });
  try {
    fs.cpSync(src, stage, { recursive: true, filter: p => { const parts = path.relative(src, p).split(path.sep); return !parts.includes('node_modules') && parts[0] !== 'data'; } });
  } catch (e) {
    fs.rmSync(stage, { recursive: true, force: true });
    throw e;
  }
  fs.mkdirSync(dst, { recursive: true });
  const keep = new Set(['data', 'node_modules']);
  for (const e of fs.readdirSync(dst)) {
    if (keep.has(e)) continue;
    if (e === 'config.js' && !templateHasConfig(sub)) continue;
    fs.rmSync(path.join(dst, e), { recursive: true, force: true });
  }
  for (const e of fs.readdirSync(stage)) {
    if (keep.has(e) && fs.existsSync(path.join(dst, e))) continue;
    fs.renameSync(path.join(stage, e), path.join(dst, e));
  }
  fs.rmSync(stage, { recursive: true, force: true });
  repairMissing(src, dst);
  writeConfig(sub);
  return diffSnapshots(snapshot(dst), before, !templateHasConfig(sub));
}

function loadFrom(dir) {
  vitesse.flushData();
  for (const k of Object.keys(require.cache)) if (k.startsWith(dir + path.sep)) delete require.cache[k];
  // Node garde aussi chaque module chargé ici : sans ça, l'ancien bot restait en mémoire à chaque redémarrage.
  module.children = module.children.filter(m => !m.filename?.startsWith(dir + path.sep));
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

// Une copie à moitié à jour (mise à jour coupée, fichier abîmé) empêche le bot de démarrer : on la remplace par la
// version actuelle, puis on réessaie une fois. data/ et config.js sont gardés.
function loadOrRepair(sub, dir) {
  try { return loadFrom(dir); } catch (e) {
    const d = sourceDiff(sub);
    if (!d.added.length && !d.removed.length && !d.changed.length) throw e;
    console.warn(`[bot ${sub.id}] copie abîmée (${e.message.split('\n')[0]}), remplacée par la version actuelle.`);
    refreshSource(sub);
    return loadFrom(dir);
  }
}

function applyStatus(client, sub) {
  if (!client?.user) return;
  const st = sub.status || { type: 'Playing', text: '', presence: 'online' };
  clearInterval(client.statusTimer);
  const type = ActivityType[st.type] ?? ActivityType.Playing;
  const show = text => client.user.setPresence({
    status: st.presence || 'online',
    activities: !text ? [] : type === ActivityType.Custom
      ? [{ name: 'Custom Status', state: text, type }]
      : [{ name: text, type, ...(type === ActivityType.Streaming && st.url ? { url: st.url } : {}) }]
  });
  // Plusieurs textes : ils s'affichent chacun leur tour.
  const texts = [st.text, ...(st.rotate || [])].filter(Boolean);
  show(texts[0]);
  if (texts.length < 2) return;
  let n = 0;
  client.statusTimer = setInterval(() => {
    if (!client.isReady()) return clearInterval(client.statusTimer);
    show(texts[++n % texts.length]);
  }, Math.max(1, Number(st.minutes) || 5) * 60000);
  client.statusTimer.unref?.();
}

async function start(sub) {
  const id = sub.id;
  stop(id);
  const box = { stopped: false, list: new Set() };
  timers.set(id, box);
  return scope.run(box, () => launch(sub, box));
}

// Lire le code d'un bot occupe tout le processus : un bot à la fois, en laissant passer les autres entre deux.
let line = Promise.resolve();
const turn = () => (line = line.then(() => new Promise(r => setImmediate(r))));

async function launch(sub, box) {
  const id = sub.id;
  if (sub.suspended) return { ok: false, error: "Bot suspendu par l'équipe." };
  if (retired(sub.product)) return { ok: false, error: RETIRED };
  if (inMaintenance(sub)) return { ok: false, error: 'Bot en maintenance.' };
  if (!sub.token) return { ok: false, error: 'Aucun token.' };
  // Chaque demarrage a son numero : un stop() ou un demarrage plus recent rend celui-ci obsolete.
  const gen = nextGen(id);
  let cancelStart;
  const cancelled = new Promise((_, reject) => { cancelStart = reject; });
  cancelled.catch(() => {});
  cancels.set(id, cancelStart);
  const supersededError = { ok: false, superseded: true, error: 'Démarrage remplacé par un autre.' };
  const isCurrent = () => generations.get(id) === gen;
  let client;
  const drop = () => {
    if (running.get(id) === client) running.delete(id);
    blacklist.unregister(`sub:${id}`, client);
    killClient(client);
    if (timers.get(id) === box) clearTimers(id);
  };
  try {
    await turn();
    if (!isCurrent()) return supersededError;
    const dir = install(sub);
    const { commands, events, botCfg } = loadOrRepair(sub, dir);
    const intents = await op.adaptIntents(sub.token, (botCfg.intents || ['Guilds']).map(n => (typeof n === 'string' ? GatewayIntentBits[n] : n)).filter(n => n !== undefined));
    if (!isCurrent()) return supersededError;
    const partials = (botCfg.partials || []).map(n => (typeof n === 'string' ? Partials[n] : n)).filter(n => n !== undefined);
    client = new Client({ intents, partials, ...memory.options() });
    memory.track(client);
    if (!require('./botsettings').BLOCKED.has(sub.product)) vitesse.attach(client);
    const { emit } = client;
    client.emit = (...a) => scope.run(box, () => emit.apply(client, a));
    // Suivi immediat : un stop() ou un nouveau start() peut l'arreter pendant la connexion.
    running.set(id, client);
    blacklist.register(`sub:${id}`, client);
    blacklist.attach(client);
    client.commands = commands;
    require('./appEmojis').attach(client, sub.product);
    globalThis.__glowEmojis = require('./appEmojis');
    if (!require('./botsettings').BLOCKED.has(sub.product)) guildstats.attach(sub, client);
    guildconf.attach(client, sub, dir);
    // Les owners du manager sont owners de chaque bot (data/owners.json, lu par les bots).
    if (!require('./botsettings').BLOCKED.has(sub.product)) { try { require('./botowners').ensureManagerOwners(dir); } catch (e) { console.warn('[owners]', e.message); } }
    // « @bot prefix & » sur tous les bots (Gestion le fait lui-même, Gestion V4 lit déjà la mention comme préfixe).
    if (!/^Gestion( V4)?$/.test(sub.product) && !require('./botsettings').BLOCKED.has(sub.product)) require('./botowners').attachMentionPrefix(client, sub, dir);
    // /owner et <préfixe>owner sur tous les bots qui ne les ont pas déjà (Gestion a les siens).
    if (!/^Gestion$/.test(sub.product) && !require('./botsettings').BLOCKED.has(sub.product)) {
      const botowners = require('./botowners');
      if (!commands.has('owner')) commands.set('owner', botowners.slash(sub, dir));
      botowners.attachPrefix(client, sub, dir);
    }
    if (!require('./botsettings').BLOCKED.has(sub.product)) {
      const arrivee = require('./arrivee');
      if (!arrivee.OWN.has(sub.product)) arrivee.welcome(client, sub, dir);
    }
    require('./oo').attach(client, sub, dir); // <préfixe>oo des bots Gestion
    // Une commande renommée par le client garde son nom interne (`key`) pour les réglages et les permissions.
    const keyOf = name => commands.get(name)?.key || name;
    client.slashNames = [...commands.keys()].map(keyOf);
    client.refreshCommands = () => require('./slash').publish(client, commands, { current: isCurrent });
    client.supportNotice = (user, channel) => { sendSupportOnce(sub, user, channel).catch(() => {}); };
    client.on(Events.Error, e => {
      console.error(`[bot ${sub.id}] erreur client :`, e);
      errorlog.record(sub, e, 'client');
    });

    client.on(Events.InteractionCreate, async i => {
      try {
        if (i.isChatInputCommand()) {
          const c = commands.get(i.commandName);
          if (c && await client.commandGate(i, keyOf(i.commandName))) {
            // Sans attendre : la réponse à la commande ne doit pas être retardée par ce message.
            sendSupportOnce(sub, i.user, i.channel, i).catch(() => {});
            await client.commandRun(i, keyOf(i.commandName), () => c.execute(i, client, sub));
          }
        } else if (i.isAutocomplete()) {
          const c = commands.get(i.commandName);
          if (c?.autocomplete) await c.autocomplete(i, client, sub);
        }
      } catch (e) {
        // Interaction expiree (10062) : rien a repondre, on ne pollue pas le journal d'erreurs.
        if (e?.code === 10062) return console.error(`[bot ${sub.id}] interaction expirée (10062)`);
        console.error(`[bot ${sub.id}]`, e);
        errorlog.record(sub, e, i.isChatInputCommand?.() ? `commande /${i.commandName}` : 'interaction');
        await explain.answer(i, e);
      }
    });
    for (const e of events) {
      client[e.once ? 'once' : 'on'](e.name, (...a) => {
        Promise.resolve().then(() => e.execute(...a, client, sub)).catch(err => {
          // Meme chose pour un composant (menu, bouton, formulaire) clique trop tard.
          if (err?.code === 10062) return console.error(`[bot ${sub.id}] interaction expirée (10062)`);
          console.error(`[bot ${sub.id}] ${e.name} :`, err);
          errorlog.record(sub, err, `event ${e.name}`);
          if (e.name === 'interactionCreate') return explain.answer(a[0], err);
        });
      });
    }

    // Le delai couvre client.login() ET ClientReady : sans ca, une connexion WebSocket bloquee
    // peut laisser client.login() en boucle de reconnexion sans jamais rendre la main.
    let loginTimer = null;
    const ready = new Promise((res, rej) => {
      loginTimer = setTimeout(() => rej(new Error('Delai de connexion depasse.')), LOGIN_TIMEOUT_MS);
      if (loginTimer.unref) loginTimer.unref();
      client.once(Events.ClientReady, () => { clearTimeout(loginTimer); res(); });
    });
    ready.catch(() => {});
    const loginTask = (async () => {
      await client.login(sub.token);
      if (!client.isReady?.()) await ready;
    })();
    loginTask.catch(() => {});
    try {
      await Promise.race([loginTask, ready, cancelled]);
    } finally {
      if (loginTimer) clearTimeout(loginTimer);
    }
    if (!isCurrent()) {
      drop();
      return supersededError;
    }

    const name = client.user.username;
    const appId = client.user.id;
    const avatar = client.user.displayAvatarURL({ extension: 'png', size: 128 });
    if (sub.name !== name || sub.appId !== appId || sub.avatar !== avatar) {
      sub.name = name;
      sub.appId = appId;
      sub.avatar = avatar;
      save();
    }
    applyStatus(client, sub);
    running.set(id, client);
    // N'enregistre les commandes que si elles ont change : un PUT global est lent et limite par Discord.
    // Fait en arriere-plan : le bot est deja en ligne, inutile d'attendre la reponse de Discord.
    require('./slash').publish(client, commands, { current: isCurrent }).catch(e => console.error(`[bot ${sub.id}] commandes :`, e.message));
    return { ok: true, name: sub.name };
  } catch (e) {
    drop();
    if (!isCurrent()) return supersededError;
    // Le client a coupé ses intents depuis la dernière fois : on relit ses réglages, puis un seul nouvel essai.
    if (/disallowed intents/i.test(e.message) && op.forget(sub.token)) return start(sub);
    const msg = /disallowed intents/i.test(e.message)
      ? 'Intents privilégiés non activés : activez Server Members Intent et Message Content Intent sur le Developer Portal du bot.'
      : /token/i.test(e.message) ? 'Token invalide.' : e.message;
    errorlog.record(sub, new Error(msg), 'démarrage');
    return { ok: false, error: msg };
  } finally {
    if (cancels.get(id) === cancelStart) cancels.delete(id);
  }
}

// Arrete le bot et invalide tout demarrage en cours pour ce bot.
function stop(id) {
  nextGen(id);
  cancelPending(id);
  vitesse.flushData();
  const c = running.get(id);
  if (c) { blacklist.unregister(`sub:${id}`, c); require('./permbots').forget(id); killClient(c); running.delete(id); }
  clearTimers(id);
}

// Demarre tous les bots en parallele au lieu de l'un apres l'autre : chaque bot a son propre token,
// donc ses propres limites Discord. Une seule fois par processus : les appels suivants attendent le meme bilan.
let boot = null;
const startAll = () => (boot ||= bootAll());
async function bootAll() {
  const list = data.subs.filter(s => s.token && !s.expired && !s.disabled && !s.suspended && !inMaintenance(s) && !retired(s.product));
  const limit = Math.max(1, Math.min(32, Number(config.startConcurrency) || 32));
  const t0 = Date.now();
  let next = 0, ok = 0;
  const worker = async () => {
    while (next < list.length) {
      const s = list[next++];
      const r = await start(s).catch(e => ({ ok: false, error: e.message }));
      if (r.ok) ok++;
      else if (!r.superseded) console.log(`[bot ${s.id}] ${r.error}`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  if (list.length) console.log(`[bots] ${ok}/${list.length} bot(s) démarré(s) en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // Le code préparé est écrit sur le disque une fois le démarrage fini, au calme.
  setTimeout(() => { try { require('module').flushCompileCache?.(); } catch {} }, 10000).unref();
  return { ok, total: list.length };
}

module.exports = { start, stop, startAll, inMaintenance, retired, RETIRED, writeConfig, refreshSource, sourceDiff, loadOrRepair, metaOf, applyStatus, sendSupportOnce, get: id => running.get(id), isRunning: id => running.has(id), generation: id => generations.get(id), dirOf };