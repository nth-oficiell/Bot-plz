const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require('discord.js');
const store = require('./store');
const { td, sep, V2, ContainerBuilder, brut } = require('./ui');
const createCore = require('./gwcore');

const KEY = 'giveaways';
const NO_MENTIONS = { parse: [] };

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

function canManage(i) {
  const { P, hasModAccess } = require('./slash-core');
  return hasModAccess(i.member, i.user, i.guildId, [P.ManageMessages]);
}

const core = createCore({
  dm: true,
  status: true,
  messages: (guildId, userId) => require('./msgstats').totals(guildId)[userId] || 0,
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
  canManage,
});

const endGiveaway = async (client, gw) => !!await core.end(client, gw);

// `i` : { guildId, user, client } (commande ou panneau).
const create = (i, opts) => core.create(i.client, i.guild || i.client?.guilds?.cache?.get(i.guildId) || { id: i.guildId }, i.user, { ...opts, mode: 'button' });

// +check : les gagnants respectent-ils encore les conditions ?
async function checkView(guild, gw, note) {
  const rows = [];
  const bad = [];
  for (const id of gw.winners) {
    const m = await guild.members.fetch({ user: id, withPresences: true }).catch(() => guild.members.cache.get(id) || null);
    const f = m ? core.failed(m, gw).map((c) => c.they) : ['n’est plus sur le serveur'];
    if (f.length) bad.push(id);
    rows.push(f.length ? `<@${id}> : ne respecte pas (${f.join(', ')})` : `<@${id}> : respecte les conditions`);
  }
  const conds = core.conditions(gw, {}).map((c) => c.line);
  const c = new ContainerBuilder();
  c.addTextDisplayComponents(td(`## ${require('./icons')('Vérification des gagnants du giveaway')}`));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(brut(td([
    `**Lot :** ${gw.prize}`,
    ...(conds.length ? conds : ['**Conditions :** aucune']),
    '',
    gw.winners.length ? rows.join('\n') : 'Aucun gagnant pour l’instant.',
  ].join('\n'))));
  if (bad.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`gw_fix:${gw.id}`).setStyle(ButtonStyle.Danger).setLabel(`Retirer et remplacer ${bad.length} gagnant${bad.length > 1 ? 's' : ''}`),
    new ButtonBuilder().setCustomId(`gw_chk:${gw.id}`).setStyle(ButtonStyle.Secondary).setLabel('Revérifier')));
  else if (gw.winners.length) c.addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`gw_chk:${gw.id}`).setStyle(ButtonStyle.Secondary).setLabel('Revérifier')));
  c.addSeparatorComponents(sep());
  c.addTextDisplayComponents(td(`-# ${note || `ID : ${gw.id}`}`));
  return { components: [c], flags: V2, allowedMentions: NO_MENTIONS };
}

// « Vérifier » et « Retirer et remplacer » sont propres à ce bot, le reste vient du moteur commun.
async function onInteraction(interaction) {
  if (!interaction.isButton?.() || !/^gw_(fix|chk):/.test(interaction.customId)) return core.onInteraction(interaction);
  const [kind, gid] = interaction.customId.split(':');
  const reply = (content) => interaction.reply(core.say(content)).catch(() => {});
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) { await reply('Il faut la permission « Gérer les messages ».'); return true; }
  const gw = forButton(interaction.guildId, gid);
  if (!gw) { await reply('Ce giveaway est introuvable.'); return true; }
  await interaction.deferUpdate().catch(() => {});
  let note;
  if (kind === 'gw_fix') {
    const bad = [];
    for (const id of gw.winners) {
      const m = await interaction.guild.members.fetch({ user: id, withPresences: true }).catch(() => null);
      if (!m || core.failed(m, gw).length) bad.push(id);
    }
    const fresh = await core.replaceWinners(interaction.client, gw, bad);
    note = `${bad.length} gagnant${bad.length > 1 ? 's' : ''} retiré${bad.length > 1 ? 's' : ''}, ${fresh.length} nouveau${fresh.length > 1 ? 'x' : ''} tiré${fresh.length > 1 ? 's' : ''}.`;
  }
  await interaction.editReply(await checkView(interaction.guild, gw, note)).catch(() => {});
  return true;
}

const { link, render, parseEmoji, reroll, pause, unpause, start, panel, failed } = core;

module.exports = {
  checkView, failed, list, find, link, render, parseEmoji, create, endGiveaway, reroll, pause, unpause, start, onInteraction, panel
};
