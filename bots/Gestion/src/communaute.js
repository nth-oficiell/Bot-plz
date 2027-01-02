// Communauté : réponses automatiques (+autoreply), salon de comptage (+comptage), rappel de bump (+bump),
// et réactions avec un gif (+hug, +pat, +slap).
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } = require('discord.js');
const { card, brut, V2, modal, short, paragraph, radio } = require('./ui');
const store = require('./store');
const { fiche, menu, btn: button, buttons, roles, clean } = require('./kit');
const pages = require('./pages');

const BLUE = 0x5865F2, RED = 0xED4245, GREEN = 0x57F287;
const secret = (t, color = RED) => ({ components: [card(color, [t])], flags: V2 | MessageFlags.Ephemeral });
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const canManage = i => i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
const NEED = 'Il faut la permission « Gérer le serveur ».';

// ---------- Réponses automatiques ----------
const AR = gid => store.get(gid, 'autoreply', { list: [] });
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function arPanel(gid, note, page = 0) {
  const list = AR(gid).list, t = pages.tranche(list, page), un = (s, n) => clean(s, n).replace(/\n/g, ' ');
  const lignes = t.list.map(r => `**${un(r.trigger, 60)}** ${r.exact ? '(exact)' : '(contient)'} : ${un(r.reply, 80)}`);
  return fiche({
    title: 'Réponses automatiques', sub: 'Quand un message contient un mot (ou est exactement ce mot), le bot répond tout seul.',
    parts: [{
      text: [`**Réponses (${list.length}/25)**`, lignes.join('\n') || '*aucune*', pages.numero(t)].filter(Boolean).join('\n'),
      side: button('cm_ar_add', 'Ajouter', list.length >= 25),
      rows: list.length ? [menu('cm_ar_del', 'Supprimer une réponse', list.map(r => [`t:${r.trigger}`, r.trigger, r.reply]))] : [],
    }],
    rows: [pages.nav(p => `cm_ar_page:${p}`, t)],
    foot: note || undefined,
  }).components[0];
}

const cool = new Map(); // salon -> dernière réponse, pour ne pas spammer
async function autoReply(message) {
  const list = store.peek(message.guild.id, 'autoreply')?.list;
  if (!list?.length) return false;
  const text = norm(message.content);
  if (!text) return false;
  const hit = list.find(r => {
    const t = norm(r.trigger);
    if (r.exact) return text === t;
    return new RegExp(`(^|[^a-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text);
  });
  if (!hit) return false;
  const k = `${message.channel.id}:${hit.trigger}`;
  if (Date.now() - (cool.get(k) || 0) < 5000) return false;
  cool.set(k, Date.now());
  await brut(() => message.reply({ components: [card(null, [hit.reply.replaceAll('{user}', `<@${message.author.id}>`)])], flags: V2, allowedMentions: { users: [message.author.id], repliedUser: false } })).catch(() => {});
  return true;
}

// ---------- Salon de comptage ----------
const CT = gid => store.get(gid, 'counting', { channel: null, n: 0, last: null, best: 0 });

async function counting(message) {
  const c = store.peek(message.guild.id, 'counting');
  if (!c?.channel || c.channel !== message.channel.id) return false;
  const m = /^\s*(\d{1,9})\b/.exec(message.content || '');
  if (!m) return false;
  const num = Number(m[1]);
  const s = CT(message.guild.id);
  let why = null;
  if (message.author.id === s.last) why = 'On ne compte pas deux fois de suite.';
  else if (num !== s.n + 1) why = `Le nombre attendu était **${s.n + 1}**.`;
  if (!why) { s.n = num; s.last = message.author.id; if (num > s.best) s.best = num; store.save(); return true; }
  const reached = s.n;
  s.n = 0; s.last = null; store.save();
  await message.channel.send({ components: [card(RED, ['## Comptage perdu', `<@${message.author.id}> s’est trompé. ${why}`, `On était arrivé à **${reached}**. Record : **${s.best}**.`, 'On repart de **1**.'])], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
  return true;
}

async function comptage(i) {
  if (!canManage(i)) return i.reply(secret(NEED));
  const ch = i.options.getChannel('salon');
  const s = CT(i.guildId);
  if (!ch) {
    if (!s.channel) return i.reply({ components: [card(BLUE, ['## Salon de comptage', 'Aucun salon. Choisis-en un avec `comptage #salon`. Pour arrêter : `comptage` puis le bouton.'])], flags: V2 });
    return i.reply({ components: [card(BLUE, ['## Salon de comptage', `**Salon :** <#${s.channel}>\n**Nombre actuel :** ${s.n}\n**Record :** ${s.best}`],
      [new ActionRowBuilder().addComponents(btn('cm_ct_off', 'Arrêter le comptage', ButtonStyle.Danger), btn('cm_ct_reset', 'Remettre à zéro'))])], flags: V2 });
  }
  Object.assign(s, { channel: ch.id, n: 0, last: null });
  store.save();
  return i.reply({ components: [card(GREEN, ['## Salon de comptage', `Le comptage commence dans <#${ch.id}>. Le premier nombre est **1**.`, '-# Chacun son tour : un membre ne peut pas compter deux fois de suite.'])], flags: V2 });
}

// ---------- Rappel de bump (Disboard) ----------
const DISBOARD = '302050872383242240';
const BP = gid => store.get(gid, 'bump', { on: false, role: null, channel: null, next: 0, reminded: true, count: {} });
const TWO_H = 2 * 60 * 60 * 1000;

function bumpPanel(guild, note) {
  const b = BP(guild.id);
  return fiche({
    title: 'Rappel de bump', sub: '-# Après un `/bump` de Disboard, je remercie la personne et je rappelle 2 heures plus tard.',
    parts: [
      { text: `**État :** ${b.on ? 'activé' : 'désactivé'}${b.next > Date.now() ? `\n**Prochain bump :** <t:${Math.floor(b.next / 1000)}:R>` : ''}`, side: btn('cm_bp_toggle', b.on ? 'Désactiver' : 'Activer') },
      { text: `**Rôle mentionné :** ${b.role ? `<@&${b.role}>` : '*aucun*'}`, rows: [roles('cm_bp_role', 'Choisis le rôle à mentionner', guild.roles.cache.has(b.role) ? b.role : null)] },
    ],
    foot: note || undefined,
  }).components[0];
}

async function bumpWatch(message) {
  if (message.author?.id !== DISBOARD || !message.guild) return false;
  const b = store.peek(message.guild.id, 'bump');
  if (!b?.on) return false;
  const text = (message.embeds || []).map(e => `${e.description || ''} ${e.title || ''}`).join(' ');
  if (!/bump (done|effectu)/i.test(text)) return false;
  const who = message.interactionMetadata?.user?.id || message.interaction?.user?.id;
  const s = BP(message.guild.id);
  Object.assign(s, { channel: message.channel.id, next: Date.now() + TWO_H, reminded: false });
  if (who) s.count[who] = (s.count[who] || 0) + 1;
  store.save();
  startBumpTimer(message.client);
  await message.channel.send({ components: [card(GREEN, ['## Merci pour le bump', who ? `Merci <@${who}> ! Ça fait **${s.count[who]}** bump${s.count[who] > 1 ? 's' : ''} pour toi.` : 'Merci pour le bump !', `-# Prochain bump possible <t:${Math.floor(s.next / 1000)}:R>.`])], flags: V2, allowedMentions: { parse: [] } }).catch(() => {});
  return true;
}

let bumpTimer = null;
function startBumpTimer(client) {
  if (bumpTimer) return;
  const mine = bumpTimer = setInterval(async () => {
    if (!client.token || client.ws?.destroyed) return clearInterval(mine); // bot arrêté ou relancé
    for (const gid of store.guildsWith('bump')) {
      const b = store.peek(gid, 'bump');
      if (!b?.on || b.reminded || !b.next || Date.now() < b.next) continue;
      b.reminded = true; store.save();
      const ch = await client.channels.fetch(b.channel).catch(() => null);
      await ch?.send({ components: [card(BLUE, ['## C’est l’heure du bump', 'Le serveur peut être bumpé à nouveau. Tape `/bump` pour le faire remonter sur Disboard.', b.role ? `<@&${b.role}>` : null])], flags: V2, allowedMentions: { roles: b.role ? [b.role] : [] } }).catch(() => {});
    }
  }, 60_000);
  bumpTimer.unref?.();
}

async function bump(i) {
  if (!canManage(i)) return i.reply(secret(NEED));
  startBumpTimer(i.client);
  return i.reply({ components: [bumpPanel(i.guild)], flags: V2 });
}

// ---------- Câlins et réactions ----------
const ACTIONS = {
  hug: { title: 'Câlin', text: (a, b) => `<@${a}> fait un câlin à <@${b}>.` },
  pat: { title: 'Caresse', text: (a, b) => `<@${a}> caresse la tête de <@${b}>.` },
  slap: { title: 'Claque', text: (a, b) => `<@${a}> met une claque à <@${b}>.` },
};
async function gifOf(kind) {
  try {
    const r = await fetch(`https://nekos.best/api/v2/${kind}`, { signal: AbortSignal.timeout(6000) });
    return r.ok ? (await r.json())?.results?.[0]?.url || null : null;
  } catch { return null; }
}
function action(kind) {
  return async i => {
    const target = i.options.getUser('membre');
    const a = ACTIONS[kind];
    if (target.id === i.user.id) return i.reply(secret('Choisis quelqu’un d’autre que toi.', BLUE));
    const url = await gifOf(kind);
    return i.reply({ components: [card(BLUE, [`## ${a.title}`, a.text(i.user.id, target.id), url ? { gallery: url } : null])], flags: V2, allowedMentions: { users: [target.id] } });
  };
}

// ---------- Messages et interactions ----------
async function onMessage(message) {
  if (!message.guild) return false;
  if (await bumpWatch(message)) return true;
  if (message.author.bot) return false;
  return counting(message);
}

// Après les commandes : pas de réponse automatique sur un message qui commence par le préfixe.
async function afterCommands(message) {
  if (!message.guild || message.author.bot) return;
  const prefix = require('./owner').guildPrefix(message.guild.id);
  if (prefix && message.content?.startsWith(prefix)) return;
  await autoReply(message);
}

async function autoreply(i) {
  if (!canManage(i)) return i.reply(secret(NEED));
  return i.reply({ components: [arPanel(i.guildId)], flags: V2 });
}

async function onInteraction(i) {
  if (!canManage(i)) return i.reply(secret(NEED));
  const id = i.customId;
  if (id === 'cm_ar_add') return i.showModal(modal('cm_ar_save', 'Nouvelle réponse automatique', [
    ['Mot ou phrase qui déclenche', short('trigger', true, { max: 60, placeholder: 'ip' })],
    ['Réponse du bot', paragraph('reply', true, { max: 1500, placeholder: 'L’IP du serveur est play.exemple.fr ({user} = la personne)' })],
    ['Quand répondre ?', radio('mode', [['contient', 'Le message contient ce mot', 'Ex. « c’est quoi l’ip ? »'], ['exact', 'Le message est exactement ce mot', 'Ex. « ip » tout seul']])],
  ]));
  if (id === 'cm_ar_save') {
    const ar = AR(i.guildId);
    const trigger = i.fields.getTextInputValue('trigger').trim();
    const reply = i.fields.getTextInputValue('reply').trim();
    let mode = 'contient'; try { mode = i.fields.getRadioGroup('mode') || mode; } catch {}
    if (!norm(trigger)) return i.reply(secret('Le mot est vide.'));
    if (!reply) return i.reply(secret('La réponse est vide.'));
    ar.list = ar.list.filter(r => norm(r.trigger) !== norm(trigger));
    if (ar.list.length >= 25) return i.reply(secret('25 réponses au plus.'));
    ar.list.push({ trigger, reply, exact: mode === 'exact' });
    store.save();
    return i.update({ components: [arPanel(i.guildId, 'Réponse ajoutée.')], flags: V2 });
  }
  if (id === 'cm_ar_del') {
    const ar = AR(i.guildId);
    // Par le mot, pas par la place : sur un panneau resté ouvert, une autre réponse aurait été supprimée.
    const at = ar.list.findIndex(r => `t:${r.trigger}` === i.values[0]);
    if (at >= 0) { ar.list.splice(at, 1); store.save(); }
    return i.update({ components: [arPanel(i.guildId, at >= 0 ? 'Réponse supprimée.' : 'La liste a changé : la voici à jour.')], flags: V2 });
  }
  if (id.startsWith('cm_ar_page:')) return i.update({ components: [arPanel(i.guildId, null, Number(id.split(':')[1]))], flags: V2 });
  if (id === 'cm_ct_off' || id === 'cm_ct_reset') {
    const s = CT(i.guildId);
    if (id === 'cm_ct_off') s.channel = null;
    s.n = 0; s.last = null; store.save();
    return i.update({ components: [card(GREEN, ['## Salon de comptage', id === 'cm_ct_off' ? 'Le comptage est arrêté.' : 'Le compteur repart de **1**.'])], flags: V2 });
  }
  if (id === 'cm_bp_role' || id === 'cm_bp_toggle') {
    const b = BP(i.guildId);
    let note;
    if (id === 'cm_bp_role') { b.role = i.values?.[0] || null; note = b.role ? 'Rôle enregistré.' : 'Plus de rôle mentionné.'; }
    else { b.on = !b.on; note = b.on ? 'Rappel activé. Il démarre au prochain /bump.' : 'Rappel désactivé.'; }
    store.save();
    return i.update({ components: [bumpPanel(i.guild, note)], flags: V2 });
  }
}

module.exports = { onMessage, afterCommands, onInteraction, autoreply, comptage, bump, startBumpTimer, hug: action('hug'), pat: action('pat'), slap: action('slap') };
