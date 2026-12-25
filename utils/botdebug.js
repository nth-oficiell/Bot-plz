'use strict';

// Onglet « Débogage » d'un bot (owners) : état interne, console, journal Discord, permissions, données et actions poussées.
// Un token, une clé ou un fichier qui en contient ne sort jamais d'ici.
const fs = require('fs');
const path = require('path');
const { IntentsBitField, PermissionsBitField, Partials } = require('discord.js');
const { save } = require('./db');
const errorlog = require('./errorlog');
const monitor = require('./monitor');
const { BLOCKED } = require('./botsettings');

const fail = (status, message) => Object.assign(new Error(message), { status });
const WATCH_MS = 15 * 60 * 1000;
const MAX_FILE = 512 * 1024;
const MAX_NOTES = 300;
const GATEWAY = ['Prêt', 'Connexion', 'Reconnexion', 'En attente', 'Presque prêt', 'Déconnecté', 'Attend les serveurs', 'S’identifie', 'Reprend la session'];
const SECRET_KEY = /token|secret|password|passwd|cookie|api_?key|private_?key/i;
const SECRET_TEXT = /[\w-]{23,28}\.[\w-]{6}\.[\w-]{27,}|"[^"]*(token|secret|password|cookie|api_?key|private_?key)[^"]*"\s*:\s*"[^"]{8,}"/i;
const PERMS = {
  ViewChannel: 'Voir les salons', SendMessages: 'Envoyer des messages', EmbedLinks: 'Intégrer des liens', AttachFiles: 'Joindre des fichiers', ReadMessageHistory: 'Lire l’historique',
  ManageMessages: 'Gérer les messages', ManageRoles: 'Gérer les rôles', ManageChannels: 'Gérer les salons', KickMembers: 'Expulser', BanMembers: 'Bannir', ModerateMembers: 'Rendre muet', ViewAuditLog: 'Voir les logs du serveur',
};

const watching = new Map(); // id du bot -> { client, until, notes, timer, off }

const allowed = sub => { if (BLOCKED.has(sub.product)) throw fail(400, 'Pas de débogage pour ce bot.'); };
const only = client => { if (!client?.isReady?.()) throw fail(409, 'Le bot doit être en ligne.'); return client; };

// -------------------------------------------------------------- journal Discord, à la demande

function unwatch(id) {
  const w = watching.get(id);
  if (!w) return;
  watching.delete(id);
  clearTimeout(w.timer);
  w.off();
}

function watch(id, client) {
  unwatch(id);
  const notes = [];
  const note = (level, text) => { notes.push({ at: Date.now(), level, text: monitor.redact(String(text)).slice(0, 300) }); if (notes.length > MAX_NOTES) notes.shift(); };
  const on = {
    debug: m => { if (!/heartbeat|Provided token/i.test(m)) note('log', m); },
    warn: m => note('warn', m),
    error: e => note('error', e?.message || e),
    // Seulement le nom de l'événement et du serveur : jamais le contenu des messages.
    raw: p => { if (p?.t && !/^(PRESENCE_UPDATE|TYPING_START|GUILD_CREATE)$/.test(p.t)) note('log', `Événement ${p.t}${p.d?.guild_id ? `, ${client.guilds.cache.get(p.d.guild_id)?.name || p.d.guild_id}` : ''}`); },
  };
  const rest = {
    rateLimited: r => note('warn', `Discord ralentit le bot : ${r.method} ${r.route}, ${r.timeToReset} ms`),
    response: (req, res) => { if (res.status >= 400) note('error', `Refusé par Discord (${res.status}) : ${req.method} ${req.route}`); },
  };
  for (const [k, f] of Object.entries(on)) client.on(k, f);
  for (const [k, f] of Object.entries(rest)) client.rest?.on?.(k, f);
  const timer = setTimeout(() => unwatch(id), WATCH_MS);
  timer.unref?.();
  watching.set(id, { client, until: Date.now() + WATCH_MS, notes, timer, off: () => {
    for (const [k, f] of Object.entries(on)) client.off(k, f);
    for (const [k, f] of Object.entries(rest)) client.rest?.off?.(k, f);
  } });
  note('log', 'Journal démarré');
}

// -------------------------------------------------------------- fichiers de données

function dataFiles(dir) {
  const out = [];
  const walk = (rel, depth) => {
    let list = [];
    try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const r = `${rel}/${e.name}`;
      if (out.length >= 100) return;
      if (e.isDirectory() && depth < 3) walk(r, depth + 1);
      else if (e.isFile() && e.name.endsWith('.json')) out.push(r);
    }
  };
  walk('data', 0);
  return out.map(name => {
    const size = fs.statSync(path.join(dir, name)).size;
    let locked = size > MAX_FILE ? 'Trop gros pour être ouvert ici' : '';
    if (!locked && SECRET_TEXT.test(fs.readFileSync(path.join(dir, name), 'utf8'))) locked = 'Contient des clés : il reste caché';
    return { name, size, locked };
  });
}

function readFile(sub, runner, name) {
  allowed(sub);
  const dir = runner.dirOf(sub);
  const f = dataFiles(dir).find(x => x.name === name);
  if (!f) throw fail(404, 'Ce fichier n’existe pas.');
  if (f.locked) throw fail(403, `${f.locked}.`);
  const raw = fs.readFileSync(path.join(dir, name), 'utf8');
  let text = raw;
  try { text = JSON.stringify(JSON.parse(raw), null, 2); } catch {}
  return { name, text, version: fs.statSync(path.join(dir, name)).mtimeMs };
}

// Le bot garde ses données en mémoire et les réécrit : il faut l'arrêter pendant le changement.
async function writeFile(sub, runner, body) {
  const old = readFile(sub, runner, body.name);
  let value;
  try { value = JSON.parse(String(body.text)); } catch (e) { throw fail(400, `Le JSON a une erreur : ${e.message}`); }
  const text = JSON.stringify(value, null, 2);
  if (SECRET_TEXT.test(text)) throw fail(400, 'N’écris pas de token ou de clé dans ce fichier.');
  const file = path.join(runner.dirOf(sub), old.name);
  const was = runner.isRunning(sub.id);
  if (was) { unwatch(sub.id); runner.stop(sub.id); await new Promise(r => setTimeout(r, 1500)); }
  let error = null;
  try {
    fs.copyFileSync(file, `${file}.avant`);
    fs.writeFileSync(`${file}.tmp-panel`, text);
    fs.renameSync(`${file}.tmp-panel`, file);
  } catch (e) { error = e; }
  const r = was ? await runner.start(sub) : { ok: true };
  if (error) throw fail(500, 'Impossible d’écrire ce fichier sur l’hébergeur.');
  if (!r.ok) return `${old.name} enregistré, mais le bot n’a pas redémarré : ${r.error}`;
  return `${old.name} enregistré.${was ? ' Le bot a redémarré avec.' : ''} L’ancienne version est gardée à côté.`;
}

// -------------------------------------------------------------- état complet

function hidden(value, key) {
  if (SECRET_KEY.test(key || '')) return value ? '(caché)' : '';
  if (Array.isArray(value)) return value.map(v => hidden(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hidden(v, k)]));
  return typeof value === 'string' ? monitor.redact(value) : value;
}

function payload(sub, runner) {
  allowed(sub);
  const c = runner.get(sub.id);
  const up = Boolean(c?.isReady?.());
  const dir = runner.dirOf(sub);
  const w = watching.get(sub.id);
  if (w && w.client !== c) unwatch(sub.id);
  const live = watching.get(sub.id);
  const size = x => x?.cache?.size ?? 0;
  const guilds = up ? [...c.guilds.cache.values()] : [];
  const sum = f => guilds.reduce((n, g) => n + (f(g) || 0), 0);
  let config = {};
  try { config = require(path.join(dir, 'config.js')); } catch {}
  let copy = 'absente';
  try { const d = runner.sourceDiff(sub); const n = d.added.length + d.removed.length + d.changed.length; copy = d.missing ? 'pas encore installée' : n ? `${n} fichier${n > 1 ? 's' : ''} en retard, lance /sync` : 'à jour'; } catch {}
  return {
    up,
    facts: [
      ['Connexion', c ? GATEWAY[c.ws?.status] || `Code ${c.ws?.status ?? '?'}` : 'Arrêté'],
      ['Latence', up && c.ws.ping >= 0 ? `${Math.round(c.ws.ping)} ms` : '—'],
      ['En ligne depuis', up && c.readyTimestamp ? c.readyTimestamp : null],
      ['Démarrages', runner.generation(sub.id) || 0],
      ['Fichiers du bot', copy],
      ['Commandes /', c?.commands?.size ?? '—'],
      ['Écouteurs', c?.eventNames ? c.eventNames().reduce((n, e) => n + c.listenerCount(e), 0) : '—'],
      ['Serveurs', up ? guilds.length : '—'],
      ['Membres en mémoire', up ? sum(g => size(g.members)) : '—'],
      ['Messages en mémoire', up ? [...(c.channels?.cache?.values?.() || [])].reduce((n, x) => n + size(x.messages), 0) : '—'],
      ['Utilisateurs en mémoire', up ? size(c.users) : '—'],
      ['Salons', up ? size(c.channels) : '—'],
    ],
    intents: c?.options?.intents ? new IntentsBitField(c.options.intents).toArray() : [],
    partials: (c?.options?.partials || []).map(p => Partials[p] || String(p)),
    lines: monitor.linesOf(sub.id),
    watch: live ? { until: live.until, notes: live.notes.slice(-200) } : null,
    errors: errorlog.recent(20, sub.id).map(e => ({ at: e.at, source: e.source, message: monitor.redact(e.message || ''), stack: monitor.redact(e.stack || '') })),
    guilds: guilds.slice(0, 100).map(g => {
      const me = g.members?.me;
      const admin = Boolean(me?.permissions?.has?.(PermissionsBitField.Flags.Administrator));
      return {
        id: g.id, name: g.name, admin, role: me?.roles?.highest?.name || null,
        above: me?.roles?.highest && g.roles?.cache ? [...g.roles.cache.values()].filter(r => r.position > me.roles.highest.position).length : null,
        missing: admin || !me?.permissions?.has ? [] : Object.entries(PERMS).filter(([k]) => !me.permissions.has(PermissionsBitField.Flags[k])).map(([, l]) => l),
      };
    }),
    files: dataFiles(dir),
    config: JSON.stringify(hidden(config), null, 2),
    sheet: { ownerId: String(sub.ownerId ?? ''), expiresAt: sub.expiresAt || null, disabled: Boolean(sub.disabled) },
  };
}

// -------------------------------------------------------------- actions

async function run(sub, runner, body) {
  allowed(sub);
  const c = runner.get(sub.id);
  const act = String(body.action || '');
  if (act === 'watch') { watch(sub.id, only(c)); return 'Journal Discord allumé pour 15 minutes.'; }
  if (act === 'unwatch') { unwatch(sub.id); return 'Journal Discord coupé.'; }
  if (act === 'reconnect') {
    unwatch(sub.id);
    const r = await runner.start(sub);
    if (!r.ok) throw fail(409, `Le bot n’a pas redémarré : ${r.error}`);
    return 'Le bot s’est reconnecté.';
  }
  if (act === 'commands') {
    only(c);
    const list = [...(c.commands?.values?.() || [])].map(x => x.data.toJSON());
    await c.application.commands.set(list);
    return list.length ? `${list.length} commande${list.length > 1 ? 's' : ''} renvoyée${list.length > 1 ? 's' : ''} à Discord.` : 'Ce bot n’a pas de commande / : les anciennes ont été retirées.';
  }
  if (act === 'memory') {
    only(c);
    let n = 0;
    for (const ch of c.channels.cache.values()) if (ch.messages?.cache) { n += ch.messages.cache.size; ch.messages.cache.clear(); }
    n += c.users.cache.size;
    c.users.cache.sweep?.(u => u.id !== c.user.id);
    n -= c.users.cache.size;
    return `${n} élément${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''} de la mémoire.`;
  }
  if (act === 'sheet') {
    const owner = String(body.ownerId || '').trim();
    if (!/^\d{15,22}$/.test(owner)) throw fail(400, 'Le propriétaire doit être un identifiant Discord.');
    const end = Date.parse(`${body.until}T23:59:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.until)) || !Number.isFinite(end)) throw fail(400, 'Choisis une date de fin.');
    if (end <= Date.now()) throw fail(400, 'La date de fin doit être aujourd’hui ou plus tard. Pour arrêter le bot, utilise « Suspendre ».');
    if (end > Date.now() + 10 * 366 * 86400000) throw fail(400, 'Dix ans maximum.');
    const moved = String(sub.ownerId) !== owner;
    sub.ownerId = owner;
    // Même jour : l'heure exacte ne bouge pas.
    if (!sub.expiresAt || new Date(sub.expiresAt).toLocaleDateString('en-CA') !== body.until) { sub.expiresAt = end; sub.expired = false; sub.reminded3 = false; sub.reminded1 = false; }
    save();
    if (moved && runner.isRunning(sub.id)) { const r = await runner.start(sub); return r.ok ? 'Fiche enregistrée. Le bot a redémarré pour son nouveau propriétaire.' : `Fiche enregistrée, mais le bot n’a pas redémarré : ${r.error}`; }
    try { runner.writeConfig(sub); } catch {}
    return 'Fiche enregistrée.';
  }
  if (act === 'file') return writeFile(sub, runner, body);
  throw fail(404, 'Action inconnue.');
}

module.exports = { payload, readFile, run };
