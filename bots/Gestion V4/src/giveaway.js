const store = require('./store');
const createCore = require('./gwcore');

const KEY = 'giveaways';

let saveTimer = null;

// ---------- Stockage ----------

function data(guildId) {
  let d = store.peek(guildId, KEY);
  if (!d || !Array.isArray(d.list)) {
    d = { list: [] };
    store.set(guildId, KEY, d);
  }
  return d;
}

const list = (guildId) => data(guildId).list;

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; store.save(); }, 2000);
}

function find(guildId, ref) {
  const q = String(ref || '').trim();
  if (!q) return null;
  const digits = q.match(/(\d{5,20})\D*$/)?.[1];
  return list(guildId).find((g) => g.id === q || g.messageId === q || (digits && g.messageId === digits)) || null;
}

// ---------- Moteur commun (gwcore.js) ----------

// Retrouve un giveaway par son ID, l'ID de son message ou le message qui porte le bouton.
// S'il n'est pas dans la liste en mémoire (bot redémarré, autre copie du bot), relit le fichier enregistré.
function forButton(guildId, ref, messageId) {
  const match = (g) => g && (g.id === ref || g.messageId === ref || (messageId && g.messageId === messageId));
  const found = list(guildId).find(match);
  if (found) return found;
  const saved = store.reread()?.[guildId]?.[KEY]?.list?.find(match);
  if (!saved) return null;
  data(guildId).list.push(saved);
  return saved;
}

const saveNow = () => { store.save(); store.flush(); };

const core = createCore({
  dm: true,
  all: () => store.guildsWith(KEY).flatMap(list),
  list,
  add: (gw) => list(gw.guildId).push(gw),
  button: forButton,
  prune: (dead) => {
    for (const gid of store.guildsWith(KEY)) {
      const d = data(gid);
      const before = d.list.length;
      d.list = d.list.filter((g) => !dead(g));
      if (d.list.length !== before) saveSoon();
    }
  },
  save: saveSoon,
  saveNow,
  draft: (guildId) => store.get(guildId, 'gwdraft', {}),
  saveDraft: saveNow,
  canManage: (i) => require('./core').hasModAccess(i.member, i.user, i.guildId, [require('discord.js').PermissionFlagsBits.ManageMessages]),
});

const endGiveaway = async (client, gw) => !!await core.end(client, gw);

// `i` : { guildId, user, client } (commande ou panneau).
const create = (i, opts) => core.create(i.client, i.guild || i.client?.guilds?.cache?.get(i.guildId) || { id: i.guildId }, i.user, { ...opts, mode: 'button' });

const { link, render, parseEmoji, reroll, pause, unpause, start, onInteraction, panel } = core;

module.exports = {
  list, find, link, render, parseEmoji, create, endGiveaway, reroll, pause, unpause, start, onInteraction, panel
};
