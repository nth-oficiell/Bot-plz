'use strict';

// Alertes en message privé Discord : elles arrivent sur le téléphone, même quand l'ordinateur est éteint.
const fs = require('fs');
const path = require('path');
const { data, save } = require('./db');
const config = require('../config');

const ALIVE = path.join(__dirname, '..', 'data', 'vivant.json');
const GAP = 10 * 60000; // un redémarrage normal prend bien moins

const prefs = uid => ({ down: true, back: true, ...data.settings?.alerts?.[String(uid)] });
function setPrefs(uid, body) {
  data.settings ??= {};
  data.settings.alerts ??= {};
  data.settings.alerts[String(uid)] = { down: body.down === true, back: body.back === true };
  save();
  return prefs(uid);
}

const isOwner = id => (config.ownerIds || []).map(String).includes(String(id));
const label = s => `${s.name ? `**${s.name}**` : `**${s.product}**`} (n°${s.id})`;

// Un seul message par personne, même si dix bots tombent ensemble. Pas de panneau : le texte se lit sur l'écran verrouillé.
function message(kind, subs, owner) {
  const list = subs.slice(0, 15).map(s => `• ${label(s)}`).join('\n') + (subs.length > 15 ? `\n• et ${subs.length - 15} autres` : '');
  const many = subs.length > 1;
  if (kind === 'back') return many ? `🟢 ${subs.length} bots sont revenus en ligne\n${list}` : `🟢 ${label(subs[0])} est revenu en ligne.`;
  const next = `J’essaie encore de ${many ? 'les' : 'le'} relancer. Sans message de retour,`;
  const help = owner ? 'regarde le panneau.' : 'ouvre un ticket.';
  return many ? `🔴 ${subs.length} bots sont tombés\n${list}\n${next} ${help}` : `🔴 ${label(subs[0])} est tombé. ${next} ${help}`;
}

async function dm(manager, uid, content) {
  const user = await manager.users.fetch(String(uid));
  await user.send({ content, allowedMentions: { parse: [] } });
}

async function notify(manager, kind, subs) {
  if (!subs.length) return;
  const byPerson = new Map();
  for (const s of subs) for (const id of new Set([s.ownerId, ...(config.ownerIds || [])].filter(Boolean).map(String))) byPerson.set(id, [...(byPerson.get(id) || []), s]);
  for (const [id, mine] of byPerson) {
    if (!prefs(id)[kind]) continue;
    // Messages privés fermés : rien à faire de plus.
    try { await dm(manager, id, message(kind, mine, isOwner(id))); } catch {}
  }
}

async function owners(manager, content) {
  for (const id of config.ownerIds || []) { if (prefs(id).down) { try { await dm(manager, id, content); } catch {} } }
}

const test = (manager, uid) => dm(manager, uid, '🔔 Les alertes de Glow Bots marchent. Tu recevras un message ici si un bot tombe.');

// Le manager note qu'il est en vie chaque minute : après une longue coupure, il dit combien de temps il est resté arrêté.
const beat = () => { try { fs.writeFileSync(ALIVE, JSON.stringify({ at: Date.now() })); } catch {} };
async function wakeUp(manager) {
  let at = 0;
  try { at = JSON.parse(fs.readFileSync(ALIVE, 'utf8')).at; } catch {}
  beat();
  const now = Date.now();
  if (!at || now - at < GAP) return;
  const s = t => `<t:${Math.floor(t / 1000)}:t>`;
  const min = Math.round((now - at) / 60000);
  await owners(manager, `⚠️ Le manager et tous les bots étaient arrêtés ${min < 120 ? `${min} minutes` : `${Math.floor(min / 60)} heures`}, de ${s(at)} à ${s(now)}. Ils redémarrent maintenant.`);
}

module.exports = { prefs, setPrefs, notify, owners, test, beat, wakeUp, _test: { message, ALIVE } };
