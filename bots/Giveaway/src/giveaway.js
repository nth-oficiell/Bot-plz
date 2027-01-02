const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PermissionsBitField } = require('discord.js');
const botconfig = require('./botconfig');
const createCore = require('./gwcore');
const panelstore = require('./panelstore');

const FILE = path.join(botconfig.dataDir(), 'giveaways.json');
const NO_MENTIONS = { parse: [] };
const DEFAULT_TITLE = '🎉 **GIVEAWAY** 🎉';
const DEFAULT_EMOJI = '🎉';

// ---------- Stockage ----------

let db = null;
let dirty = false;
let saveTimer = null;

function newId() {
  return crypto.randomBytes(4).toString('hex');
}

function migrate(g) {
  const msg = g.messages || {};
  const desc = msg.inviteToParticipate || msg.inviteToParticipant || null;
  let reaction = DEFAULT_EMOJI;
  if (typeof g.reaction === 'string' && g.reaction) reaction = g.reaction;
  else if (g.reaction && g.reaction.name) {
    reaction = g.reaction.id
      ? `<${g.reaction.animated ? 'a' : ''}:${g.reaction.name}:${g.reaction.id}>`
      : g.reaction.name;
  }
  const host = typeof g.hostedBy === 'string' ? g.hostedBy.match(/\d{17,20}/) : null;
  return {
    id: String(g.messageId || newId()),
    guildId: g.guildId,
    channelId: g.channelId,
    messageId: g.messageId,
    hostId: host ? host[0] : null,
    showHost: !!host,
    prize: g.prize || 'Giveaway',
    title: typeof msg.giveaway === 'string' ? msg.giveaway : null,
    description: typeof desc === 'string' ? desc : null,
    emoji: reaction,
    mode: 'reaction',
    roleId: null,
    minAgeDays: 0,
    boostersOnly: false,
    winnersCount: Math.max(1, Number(g.winnerCount) || 1),
    endAt: Number(g.endAt) || Date.now() + 3600 * 1000,
    paused: false,
    ended: false,
    endedAt: null,
    participants: [],
    winners: Array.isArray(g.winnerIds) ? g.winnerIds.slice() : [],
    imposedId: null
  };
}

function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!dirty || !db) return;
  dirty = false;
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[giveaway] sauvegarde impossible :', e.message);
  }
}

function save() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 1000);
}

function saveNow() {
  dirty = true;
  flush();
}

const flushHooks = (globalThis.__botFlushHooks ||= new Set());
flushHooks.add(flush);
if (!globalThis.__botFlushHooked) {
  globalThis.__botFlushHooked = true;
  process.on('exit', () => { for (const fn of globalThis.__botFlushHooks) { try { fn(); } catch {} } });
}

function load() {
  if (db) return db;
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (Array.isArray(parsed)) {
      // Ancien format (discord-giveaways) : on garde les giveaways en cours.
      db = { list: parsed.filter((g) => g && !g.ended && g.guildId && g.channelId && g.messageId).map(migrate) };
      saveNow();
    } else if (parsed && Array.isArray(parsed.list)) {
      db = { list: parsed.list };
    } else {
      db = { list: [] };
    }
  } catch (e) {
    db = { list: [] };
    // La prochaine sauvegarde écraserait le fichier : on en garde une copie.
    if (e.code !== 'ENOENT') {
      console.error('[giveaway] giveaways illisibles, copie gardée :', e.message);
      try { fs.renameSync(FILE, `${FILE}.abime-${Date.now()}`); } catch {}
    }
  }
  return db;
}

const all = () => load().list;
const listForGuild = (guildId, filter) => all().filter((g) => g.guildId === guildId && (!filter || filter(g)));
// guildId : ne cherche que dans ce serveur (un serveur ne peut pas toucher aux giveaways d'un autre).
function find(ref, guildId) {
  const q = String(ref || '').trim().replace(/^.*\/channels\/\d+\/\d+\//, '');
  if (!q) return null;
  return all().find((g) => (g.id === q || String(g.messageId) === q) && (!guildId || g.guildId === String(guildId))) || null;
}

// ---------- Moteur commun (gwcore.js) ----------

// Réglages du serveur faits depuis le site, et délai de la commande « reclamer ».
function server(client, guildId) {
  const c = client?.panelConf?.(guildId)?.gw || {};
  return { block: c.block, joinDays: c.joinDays, ping: c.ping, winText: c.winText, dm: c.dm, dmText: c.dmText, claimMs: panelstore.get(guildId).claimMs };
}
const claimMs = (guildId) => Math.max(0, Number(panelstore.get(guildId).claimMs) || 0);

const core = createCore({
  reaction: true,
  dm: false,
  server,
  all,
  list: (guildId) => listForGuild(guildId),
  add: (gw) => all().push(gw),
  button: (guildId, ref) => all().find((g) => g.id === ref && g.guildId === guildId) || null,
  prune: (dead) => {
    const d = load();
    const before = d.list.length;
    d.list = d.list.filter((g) => !dead(g));
    if (d.list.length !== before) save();
  },
  save,
  saveNow,
  draft: (guildId) => panelstore.get(guildId),
  saveDraft: () => panelstore.save(),
  canManage: (i) => !!i.client.commandGranted?.(i, 'reroll'),
});

const must = (gw) => { if (!gw) throw new Error('Giveaway introuvable.'); return gw; };

async function endGiveaway(client, gw) {
  must(gw);
  if (gw.ended) throw new Error('Ce giveaway est déjà terminé.');
  if (!client.guilds.cache.has(gw.guildId)) throw new Error('Serveur introuvable.');
  const winners = await core.end(client, gw);
  if (!winners) throw new Error('Ce giveaway est en cours de traitement, réessaie dans un instant.');
  return winners;
}
const reroll = async (client, gw, count) => core.reroll(client, must(gw), count);
const pause = async (client, gw) => core.pause(client, must(gw));
const unpause = async (client, gw) => core.unpause(client, must(gw));

const { link, parseEmoji, render, refusal, cleanBonus, bonusLabel, create, start, tick, onInteraction, onReaction, draftOptions, panel } = core;

module.exports = {
  DEFAULT_TITLE, DEFAULT_EMOJI, NO_MENTIONS,
  listForGuild, find, link, parseEmoji, render, refusal, cleanBonus, bonusLabel, draftOptions, panel,
  claimMs, create, endGiveaway, reroll, pause, unpause, start, onInteraction, onReaction, tick
};
