// Quota vocal du staff : heures journalières (session, objectif obligatoire, rank-up, rétrogradation, jokers),
// intégration des nouveaux staff, messages d'annonce, MP, fils perso et +progression.
// Tout se règle dans +quota. Le temps est compté minute par minute (tick de 60 s).
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags,
  PermissionFlagsBits, RoleSelectMenuBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const { card, brut, V2, modal, short, paragraph } = require('./ui');
const store = require('./store');

const KEY = 'quota';
const BLUE = 0x5865F2, RED = 0xED4245, GREEN = 0x57F287, YELLOW = 0xFEE75C, GREY = 0x99AAB5;

const MSG = {
  start: {
    label: 'Début de session',
    title: 'Heures journalières : début',
    body: 'La session des **heures journalières** vient de commencer.\n\nPour que ton temps compte, tu dois être :\n- En vocal dans un salon du serveur (hors AFK)\n\n**Objectif obligatoire** : {obligatoire} de vocal entre {debut} et {fin} (heure de Paris).\n**Objectif rank-up** : {rankup} de vocal sur la même session, pour un rank-up automatique d’un grade !\n\n**La vérification automatique se fait à {fin}.**\n\nSi tu valides ton quota ({obligatoire}), **tu gardes ton grade.**\nSi tu ne valides pas, **rétrogradation d’un grade** (sauf joker actif).',
  },
  end: {
    label: 'Fin de session',
    title: 'Heures journalières : fin',
    body: 'La session des **heures journalières** est terminée.\n\n**La vérification automatique a lieu à {fin}.** Toutes les personnes qui n’ont pas validé {obligatoire} de vocal entre **{debut} et {fin}** sont **rétrogradées** d’un grade.\n\n**Un joker** actif protège de cette rétrogradation.\nLes compteurs sont remis à zéro. Prochaine session à **{debut}**.',
  },
  integ: {
    label: 'MP d’intégration',
    title: 'Intégration staff',
    body: 'Tu commences ton **intégration** dans le staff !\n\n> Objectif : **{objectif}** de vocal dans les **{delai}** qui suivent\n> Fin du délai : {fin_delai}\n> Sans objectif atteint, **tes rôles staff seront retirés**.\n\n-# Utilise {prefix}progression pour suivre ta progression.',
  },
  integok: { label: 'MP intégration réussie', title: 'Intégration réussie', body: 'Bravo, tu as validé ton intégration avec **{temps}** de vocal. Bienvenue dans le staff !' },
  logok: { label: 'Résultat : intégration réussie', title: 'Intégration staff réussie', body: '{membre} a atteint son objectif vocal d’intégration ({temps} / {objectif}).\n\nBienvenue officiellement dans le staff !' },
  logfail: { label: 'Résultat : intégration ratée', title: 'Intégration staff non validée', body: '{membre} n’a pas atteint son objectif vocal d’intégration ({temps} / {objectif}).{action}' },
  logquota: { label: 'Résultat : quota non atteint', title: 'Quota staff non atteint', body: '{membre} n’a pas atteint son quota vocal staff **({minutes}/{obligatoire_min} min)**{action}' },
  logrank: { label: 'Résultat : rank-up', title: 'Rank-up staff', body: '{membre} a fait **{temps}** de vocal sur la session et passe au grade {grade} !' },
  integfail: { label: 'MP intégration ratée', title: 'Intégration non validée', body: 'Tu n’as fait que **{temps}** de vocal sur **{objectif}**. Tes rôles staff ont été retirés.' },
};

const DEF = {
  on: false, tz: 'Europe/Paris',
  staffRoles: [], grades: [], bottom: 'keep', // au plus bas grade : keep (rien) ou remove (retirer les rôles staff)
  start: 18, end: 5, mandatory: 60, rankupMin: 300, rankup: true, demote: true,
  countDeaf: false, countAlone: false, ignored: [],
  joker: true, jokerEvery: 180, jokerMax: 3,
  integ: true, integMin: 180, integHours: 24, integRemove: true,
  announce: null, logs: null, threads: null, ping: [], pingEveryone: false, dmResults: true,
  msgs: {},
  // État
  session: null, jokers: {}, integs: {}, th: {},
};
const conf = gid => store.get(gid, KEY, DEF);

// ---------- Outils ----------
const fmt = m => {
  m = Math.max(0, Math.round(m));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
};
const fmt2 = m => (m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `${m} min`);
const hour = h => `${h}h`;
const bar = (v, max, n = 15) => { const f = max > 0 ? Math.min(n, Math.round((v / max) * n)) : 0; return '▰'.repeat(f) + '▱'.repeat(n - f); };
const pct = (v, max) => (max > 0 ? Math.min(100, Math.floor((v / max) * 100)) : 0);
const t = (ms, s = 'f') => `<t:${Math.floor(ms / 1000)}:${s}>`;

function parts(ms, tz) {
  const o = {};
  for (const p of new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: (+o.hour) % 24 };
}
function zoned(y, m, d, h, tz) {
  const guess = Date.UTC(y, m - 1, d, h);
  const p = parts(guess, tz);
  return guess - (Date.UTC(p.y, p.m - 1, p.d, p.h) - guess);
}
const crosses = c => c.start >= c.end;
function inWindow(c, h) { return crosses(c) ? (h >= c.start || h < c.end) : (h >= c.start && h < c.end); }
// Clé de la session en cours (jour où elle a commencé) et ses bornes.
function sessionAt(c, now = Date.now()) {
  let p = parts(now, c.tz);
  if (crosses(c) && p.h < c.end) p = parts(now - 86400_000, c.tz);
  const from = zoned(p.y, p.m, p.d, c.start, c.tz);
  const day = crosses(c) ? parts(from + 86400_000, c.tz) : p;
  const to = zoned(day.y, day.m, day.d, c.end, c.tz);
  return { key: `${p.y}-${p.m}-${p.d}`, from, to };
}
const staffSet = c => new Set([...c.staffRoles, ...c.grades]);
const isStaff = (c, m) => m && !m.user.bot && m.roles.cache.some(r => staffSet(c).has(r.id));
const vars = (c, guild, extra = {}) => ({
  obligatoire: fmt(c.mandatory), rankup: fmt(c.rankupMin), debut: hour(c.start), fin: hour(c.end),
  objectif: fmt(c.integMin), delai: `${c.integHours}h`, prefix: require('./owner').guildPrefix(guild.id), serveur: guild.name, ...extra,
});
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (a, k) => (k in v ? v[k] : a));
const msgOf = (c, k) => ({ title: c.msgs[k]?.title || MSG[k].title, body: c.msgs[k]?.body || MSG[k].body });
function msgCard(c, guild, k, extra, color = BLUE, ping = false) {
  const m = msgOf(c, k), v = vars(c, guild, extra);
  const mentions = ping ? [...(c.pingEveryone ? ['@everyone'] : []), ...c.ping.map(r => `<@&${r}>`)].join(' ') : '';
  const out = card(color, [`## ${fill(m.title, v)}`, fill(m.body, v), mentions || null]);
  return c.msgs[k] ? brut(out) : out; // un texte changé par le staff reste tel quel
}
const pingMentions = c => ({ parse: c.pingEveryone ? ['everyone'] : [], roles: c.ping });

// ---------- Grades ----------
function sortedGrades(guild, c) {
  return c.grades.map(id => guild.roles.cache.get(id)).filter(Boolean).sort((a, b) => a.position - b.position);
}
function gradeOf(guild, c, m) {
  const g = sortedGrades(guild, c);
  for (let k = g.length - 1; k >= 0; k--) if (m.roles.cache.has(g[k].id)) return { list: g, idx: k, role: g[k] };
  return { list: g, idx: -1, role: null };
}
async function promote(guild, c, m) {
  const g = gradeOf(guild, c, m);
  const next = g.list[g.idx + 1];
  if (!next) return null;
  await m.roles.add(next, 'Quota : rank-up');
  if (g.role) await m.roles.remove(g.role, 'Quota : rank-up').catch(() => {});
  return next;
}
async function demote(guild, c, m) {
  const g = gradeOf(guild, c, m);
  if (g.idx > 0) {
    await m.roles.add(g.list[g.idx - 1], 'Quota : rétrogradation').catch(() => {});
    await m.roles.remove(g.role, 'Quota : rétrogradation').catch(() => {});
    return { kind: 'demote', role: g.list[g.idx - 1] };
  }
  if (c.bottom === 'remove') { await removeStaff(guild, c, m, 'Quota : rétrogradation au plus bas grade'); return { kind: 'removed' }; }
  return { kind: 'bottom' };
}
async function removeStaff(guild, c, m, why) {
  const ids = [...staffSet(c)].filter(id => m.roles.cache.has(id));
  if (ids.length) await m.roles.remove(ids, why).catch(() => {});
}

// ---------- Carte de progression ----------
function progressCard(guild, c, uid) {
  const m = guild.members.cache.get(uid);
  const s = c.session;
  const mins = s?.mins?.[uid] || 0;
  const j = c.jokers[uid] || { count: 0, progress: 0 };
  const g = m ? gradeOf(guild, c, m) : { role: null };
  const now = Date.now();
  const cur = sessionAt(c, now);
  const open = s && !s.checked && s.key === cur.key && inWindow(c, parts(now, c.tz).h);
  const lines = [
    '## Progression vocale',
    [
      `Membre : <@${uid}>`,
      s ? `Session : ${t(s.from)} → ${t(s.to, 't')} (${open ? 'en cours' : 'terminée'})` : 'Session : aucune pour l’instant',
      `Grade : ${g.role ? `<@&${g.role.id}>` : (c.grades.length ? 'aucun grade' : 'aucun grade configuré')}`,
      c.joker ? `Jokers : **${j.count}**${j.count < c.jokerMax ? `, prochain joker : ${fmt(j.progress)} / ${fmt(c.jokerEvery)}` : ' (maximum)'}` : null,
    ].filter(Boolean).map(x => `> ${x}`).join('\n'),
    '-',
  ];
  const ig = c.integs[uid];
  if (ig && !ig.done) lines.push(`**Intégration** : ${fmt(ig.mins)} / ${fmt(ig.goal)}\n\`${bar(ig.mins, ig.goal)}\` **${pct(ig.mins, ig.goal)} %**, fin ${t(ig.until, 'R')}`);
  lines.push(`**Objectif obligatoire** : ${fmt(mins)} / ${fmt2(c.mandatory)}\n\`${bar(mins, c.mandatory)}\` **${pct(mins, c.mandatory)} %**`);
  if (c.rankup) lines.push(`**Objectif rank-up** : ${fmt(mins)} / ${fmt2(c.rankupMin)}\n\`${bar(mins, c.rankupMin)}\` **${pct(mins, c.rankupMin)} %**`);
  const done = mins >= c.mandatory;
  const res = s?.results?.[uid];
  const status = res ? RESULT[res] : c.rankup && mins >= c.rankupMin ? 'Rank-up atteint' : done ? 'Quota validé' : 'Quota non validé';
  lines.push('-', `> Statut : ${status}`);
  return card(res === 'rankup' || (!res && done) ? GREEN : res === 'joker' || res === 'ok' ? GREEN : open ? YELLOW : RED, lines);
}
const RESULT = { rankup: 'Rank-up obtenu', ok: 'Quota validé', joker: 'Joker utilisé, grade gardé', demote: 'Rétrogradé', removed: 'Rôles staff retirés', bottom: 'Quota non validé (déjà au plus bas grade)', nodemote: 'Quota non validé' };

// ---------- Fils perso ----------
async function thread(guild, c, uid, create) {
  const th = c.th[uid];
  if (th) {
    const ch = await guild.channels.fetch(th.t).catch(() => null);
    if (ch) { if (ch.archived) await ch.setArchived(false).catch(() => {}); return ch; }
    delete c.th[uid];
  }
  if (!create || !c.threads) return null;
  const parent = guild.channels.cache.get(c.threads);
  const m = guild.members.cache.get(uid);
  if (!parent?.threads || !m) return null;
  const ch = await parent.threads.create({ name: `Quota ${m.displayName}`.slice(0, 90), type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 10080, reason: 'Quota : fil perso' }).catch(() => null);
  if (!ch) return null;
  await ch.members.add(uid).catch(() => {});
  c.th[uid] = { t: ch.id, m: null, sig: '' };
  store.save();
  return ch;
}
async function refreshThread(guild, c, uid, create = false) {
  if (!c.threads) return;
  const sig = `${c.session?.key}:${c.session?.mins?.[uid] || 0}:${c.jokers[uid]?.count || 0}:${c.integs[uid]?.mins || 0}:${c.session?.results?.[uid] || ''}`;
  if (c.th[uid]?.sig === sig) return;
  const ch = await thread(guild, c, uid, create);
  if (!ch) return;
  const body = { components: [progressCard(guild, c, uid)], flags: V2, allowedMentions: { parse: [] } };
  const th = c.th[uid];
  const msg = th.m && await ch.messages.fetch(th.m).catch(() => null);
  if (msg) await msg.edit(body).catch(() => {});
  else { const s = await ch.send(body).catch(() => null); if (s) th.m = s.id; }
  th.sig = sig;
  store.save();
}

// ---------- Session ----------
async function send(guild, id, body) {
  const ch = id && guild.channels.cache.get(id);
  return ch?.send?.(body).catch(() => null);
}

async function startSession(guild, c, cur) {
  c.session = { key: cur.key, from: cur.from, to: cur.to, mins: {}, checked: false, results: {} };
  store.save();
  await send(guild, c.announce, { components: [msgCard(c, guild, 'start', {}, BLUE, true)], flags: V2, allowedMentions: pingMentions(c) });
}

async function endSession(guild, c) {
  const s = c.session;
  s.checked = true;
  store.save();
  await guild.members.fetch().catch(() => {});
    for (const m of guild.members.cache.values()) {
    if (!isStaff(c, m)) continue;
    const ig = c.integs[m.id];
    if (ig && !ig.done) continue; // en intégration : pas concerné par la session
    const mins = s.mins[m.id] || 0;
    let r;
    if (c.rankup && mins >= c.rankupMin && await promote(guild, c, m).catch(() => null)) r = 'rankup';
    else if (mins >= c.mandatory) r = 'ok';
    else if (!c.demote) r = 'nodemote';
    else if (c.joker && (c.jokers[m.id]?.count || 0) > 0) { c.jokers[m.id].count--; r = 'joker'; }
    else { const d = await demote(guild, c, m); r = d.kind; if (d.role) m._qtGrade = d.role; }
    s.results[m.id] = r;
    if (c.logs && r !== 'ok') {
      const jk = c.jokers[m.id]?.count || 0;
      const action = { joker: ` et un joker a été utilisé (il en reste ${jk}). Grade gardé.`, demote: `${c.joker ? ' et n’avait aucun joker' : ''}. Rétrogradé au grade ${m._qtGrade ? `<@&${m._qtGrade.id}>` : 'inférieur'}.`, removed: `${c.joker ? ' et n’avait aucun joker' : ''}, mais est déjà au grade le plus bas. Rôles staff retirés.`, bottom: `${c.joker ? ' et n’avait aucun joker' : ''}, mais est déjà au grade le plus bas. Aucune action effectuée.`, nodemote: '. La rétrogradation est désactivée.' }[r] || '';
      const g = r === 'rankup' ? gradeOf(guild, c, m).role : null;
      const k = r === 'rankup' ? 'logrank' : 'logquota';
      await send(guild, c.logs, { components: [msgCard(c, guild, k, { membre: `<@${m.id}>`, temps: fmt(mins), minutes: mins, obligatoire_min: c.mandatory, action, grade: g ? `<@&${g.id}>` : 'suivant' }, r === 'rankup' || r === 'joker' ? GREEN : YELLOW)], flags: V2, allowedMentions: { parse: [] } });
    }
    if (c.dmResults && r !== 'ok') {
      const text = { rankup: `Tu as fait **${fmt(mins)}** de vocal : rank-up d’un grade, bravo !`, joker: `Tu as fait **${fmt(mins)}** sur **${fmt(c.mandatory)}**. Un joker a été utilisé : tu gardes ton grade.`, demote: `Tu as fait **${fmt(mins)}** sur **${fmt(c.mandatory)}** : tu perds un grade.`, removed: `Tu as fait **${fmt(mins)}** sur **${fmt(c.mandatory)}** : tes rôles staff ont été retirés.`, bottom: `Tu as fait **${fmt(mins)}** sur **${fmt(c.mandatory)}**. Tu es déjà au plus bas grade.`, nodemote: `Tu as fait **${fmt(mins)}** sur **${fmt(c.mandatory)}**.` }[r];
      await m.send({ components: [card(r === 'rankup' || r === 'joker' ? GREEN : RED, [`## Quota de ${guild.name}`, text])], flags: V2 }).catch(() => {});
    }
  }
  store.save();
  await send(guild, c.announce, { components: [msgCard(c, guild, 'end', {}, GREY, true)], flags: V2, allowedMentions: pingMentions(c) });
  for (const uid of Object.keys(s.results)) await refreshThread(guild, c, uid);
}

// ---------- Intégration ----------
async function onMemberUpdate(oldM, newM) {
  const c = store.peek(newM.guild.id, KEY);
  if (!c?.on || !c.integ || newM.user.bot) return;
  const set = staffSet(c);
  const had = oldM.roles?.cache?.some(r => set.has(r.id));
  const has = newM.roles.cache.some(r => set.has(r.id));
  if (had || !has || c.integs[newM.id]) return;
  const until = Date.now() + c.integHours * 3600_000;
  c.integs[newM.id] = { until, mins: 0, goal: c.integMin, done: false };
  store.save();
  await newM.send({ components: [msgCard(c, newM.guild, 'integ', { fin_delai: `${t(until)} (${t(until, 'R')})`, membre: `<@${newM.id}>` }, BLUE)], flags: V2 }).catch(() => {});
  await refreshThread(newM.guild, c, newM.id, true);
}

async function checkIntegs(guild, c) {
  for (const [uid, ig] of Object.entries(c.integs)) {
    if (ig.done) continue;
    const m = guild.members.cache.get(uid) || await guild.members.fetch(uid).catch(() => null);
    if (!m) { delete c.integs[uid]; continue; }
    if (ig.mins >= ig.goal) {
      ig.done = 'ok';
      await m.send({ components: [msgCard(c, guild, 'integok', { temps: fmt(ig.mins) }, GREEN)], flags: V2 }).catch(() => {});
      await send(guild, c.logs, { components: [msgCard(c, guild, 'logok', { membre: `<@${uid}>`, temps: fmt2(ig.mins), objectif: fmt(ig.goal) }, GREEN)], flags: V2, allowedMentions: { parse: [] } });
    } else if (Date.now() >= ig.until) {
      ig.done = 'fail';
      if (c.integRemove) await removeStaff(guild, c, m, 'Quota : intégration non validée');
      await m.send({ components: [msgCard(c, guild, 'integfail', { temps: fmt(ig.mins) }, RED)], flags: V2 }).catch(() => {});
      await send(guild, c.logs, { components: [msgCard(c, guild, 'logfail', { membre: `<@${uid}>`, temps: fmt2(ig.mins), objectif: fmt(ig.goal), action: c.integRemove ? ' Rôles staff retirés.' : '' }, RED)], flags: V2, allowedMentions: { parse: [] } });
    } else continue;
    store.save();
    await refreshThread(guild, c, uid);
  }
}

// ---------- Tick ----------
function counts(c, vs) {
  const ch = vs.channel;
  if (!ch || ch.id === vs.guild.afkChannelId || c.ignored.includes(ch.id) || c.ignored.includes(ch.parentId)) return false;
  if (!c.countDeaf && (vs.selfDeaf || vs.serverDeaf)) return false;
  if (!c.countAlone && ch.members.filter(m => !m.user.bot).size < 2) return false;
  return true;
}

let ticks = 0;
async function tickGuild(guild) {
  const c = store.peek(guild.id, KEY);
  if (!c?.on) return;
  const now = Date.now();
  const cur = sessionAt(c, now);
  const open = inWindow(c, parts(now, c.tz).h);
  if (open && c.session?.key !== cur.key) await startSession(guild, c, cur);
  if (!open && c.session && !c.session.checked) await endSession(guild, c);
  const counted = [];
  for (const vs of guild.voiceStates.cache.values()) {
    const m = vs.member;
    if (!m || m.user.bot || !counts(c, vs)) continue;
    const ig = c.integs[m.id];
    if (ig && !ig.done) { ig.mins++; counted.push(m.id); }
    if (!open || !c.session || c.session.checked || !isStaff(c, m)) continue;
    c.session.mins[m.id] = (c.session.mins[m.id] || 0) + 1;
    if (c.joker) {
      const j = (c.jokers[m.id] ??= { count: 0, progress: 0 });
      if (j.count < c.jokerMax && ++j.progress >= c.jokerEvery) { j.progress = 0; j.count++; }
    }
    if (!counted.includes(m.id)) counted.push(m.id);
  }
  if (counted.length) store.save();
  await checkIntegs(guild, c);
  if (ticks % 5 === 0) for (const uid of counted) await refreshThread(guild, c, uid, true);
}

let timer = null;
function start(client) {
  if (timer) return;
  const mine = timer = setInterval(async () => {
    if (!client.token || client.ws?.destroyed) return clearInterval(mine); // bot arrêté ou relancé
    ticks++;
    for (const gid of store.guildsWith(KEY)) {
      const guild = client.guilds.cache.get(gid);
      if (guild) await tickGuild(guild).catch(e => console.error('[quota]', e));
    }
  }, 60_000);
  timer.unref?.();
}

// ---------- Commandes ----------
const NEED = { components: [card(RED, ['Il faut la permission « Gérer le serveur ».'])], flags: V2 | MessageFlags.Ephemeral };
const admin = i => i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

async function progression(i) {
  const c = conf(i.guildId);
  const user = i.options.getUser('membre') || i.user;
  if (user.id !== i.user.id && !i.memberPermissions?.has(PermissionFlagsBits.ModerateMembers)) return i.reply({ components: [card(RED, ['Tu peux seulement voir ta propre progression.'])], flags: V2 | MessageFlags.Ephemeral });
  await i.guild.members.fetch(user.id).catch(() => {});
  return i.reply({ components: [progressCard(i.guild, c, user.id)], flags: V2, allowedMentions: { parse: [] } });
}

async function joker(i) {
  if (!admin(i)) return i.reply(NEED);
  const c = conf(i.guildId);
  const user = i.options.getUser('membre');
  const n = i.options.getInteger('nombre') ?? 1;
  const j = (c.jokers[user.id] ??= { count: 0, progress: 0 });
  j.count = Math.max(0, Math.min(99, j.count + n));
  store.save();
  return i.reply({ components: [card(GREEN, ['## Jokers', `<@${user.id}> a maintenant **${j.count}** joker${j.count > 1 ? 's' : ''}.`])], flags: V2, allowedMentions: { parse: [] } });
}

// +heures [debut|fin] : envoie à la main l'annonce de début ou de fin, avec les mentions, dans ce salon.
async function heures(i) {
  if (!admin(i)) return i.reply(NEED);
  const c = conf(i.guildId);
  const k = i.options.getString('moment') === 'fin' ? 'end' : 'start';
  await i.channel.send({ components: [msgCard(c, i.guild, k, {}, k === 'end' ? GREY : BLUE, true)], flags: V2, allowedMentions: pingMentions(c) });
  // Vraie commande slash : petite confirmation cachée. En préfixe : rien de plus, l'annonce suffit.
  if (typeof i.token === 'string') return i.reply({ components: [card(GREEN, ['Annonce envoyée.'])], flags: V2 | MessageFlags.Ephemeral });
}

// ---------- Panneau de réglage (+quota) ----------
const SECTIONS = [
  ['home', 'Vue d’ensemble', 'Activer et voir tous les réglages'],
  ['roles', 'Rôles et grades', 'Rôles staff, grades du plus bas au plus haut'],
  ['session', 'Session et objectifs', 'Horaires, objectif obligatoire, rank-up'],
  ['count', 'Ce qui compte', 'Sourds, seul en vocal, salons ignorés'],
  ['joker', 'Jokers', 'Gagner des jokers qui protègent'],
  ['integ', 'Intégration', 'Objectif des nouveaux staff'],
  ['salons', 'Salons et mentions', 'Annonces, résultats, fils perso, rôles mentionnés'],
  ['msgs', 'Messages', 'Modifier les textes des annonces et des MP'],
];
const nav = cur => new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('qt_nav').setPlaceholder('Aller à une section')
  .addOptions(SECTIONS.map(([v, l, d]) => ({ label: l, description: d, value: v, default: v === cur }))));
const b = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const tog = (id, on, label) => b(id, `${label} : ${on ? 'oui' : 'non'}`, on ? ButtonStyle.Success : ButtonStyle.Secondary);
const row = (...x) => new ActionRowBuilder().addComponents(...x);
const roles = ids => (ids.length ? ids.map(r => `<@&${r}>`).join(' ') : 'aucun');
const chan = id => (id ? `<#${id}>` : 'aucun');

function panel(guild, sec = 'home', note) {
  const c = conf(guild.id);
  const g = sortedGrades(guild, c);
  const foot = note ? `-# ${note}` : null;
  const P = {
    home: () => card(c.on ? GREEN : BLUE, [
      '## Quota vocal du staff',
      `**État :** ${c.on ? 'activé' : 'désactivé'}`,
      `> **Session :** de ${hour(c.start)} à ${hour(c.end)} (${c.tz})\n> **Obligatoire :** ${fmt(c.mandatory)}${c.demote ? ', sinon rétrogradation' : ''}\n> **Rank-up :** ${c.rankup ? fmt(c.rankupMin) : 'désactivé'}\n> **Jokers :** ${c.joker ? `1 toutes les ${fmt(c.jokerEvery)}, ${c.jokerMax} au plus` : 'désactivés'}\n> **Intégration :** ${c.integ ? `${fmt(c.integMin)} en ${c.integHours}h` : 'désactivée'}`,
      `> **Staff :** ${roles(c.staffRoles)}\n> **Grades :** ${g.length ? g.map(r => `<@&${r.id}>`).join(' → ') : 'aucun'}\n> **Annonces :** ${chan(c.announce)}  **Résultats :** ${chan(c.logs)}  **Fils perso :** ${chan(c.threads)}`,
      !c.staffRoles.length && !c.grades.length ? '-# Commence par « Rôles et grades » : sans rôle staff, personne n’est suivi.' : null,
      foot,
    ], [row(b('qt_on', c.on ? 'Désactiver le quota' : 'Activer le quota', c.on ? ButtonStyle.Danger : ButtonStyle.Success), b('qt_preview', 'Voir ma progression')), nav('home')]),
    roles: () => card(BLUE, [
      '## Rôles et grades',
      `**Rôles staff suivis :** ${roles(c.staffRoles)}`,
      `**Grades (du plus bas au plus haut) :** ${g.length ? g.map(r => `<@&${r.id}>`).join(' → ') : 'aucun'}`,
      '-# Les grades sont rangés par leur place dans la liste des rôles du serveur. Un rank-up donne le grade au-dessus, une rétrogradation celui en dessous.',
      `**Au plus bas grade, en cas d’échec :** ${c.bottom === 'remove' ? 'retirer les rôles staff' : 'ne rien faire'}`,
      foot,
    ], [
      row(new RoleSelectMenuBuilder().setCustomId('qt_staff').setPlaceholder('Rôles staff suivis').setMinValues(0).setMaxValues(10)),
      row(new RoleSelectMenuBuilder().setCustomId('qt_grades').setPlaceholder('Grades (rank-up / rétrogradation)').setMinValues(0).setMaxValues(15)),
      row(b('qt_bottom', c.bottom === 'remove' ? 'Plus bas grade : retirer les rôles' : 'Plus bas grade : ne rien faire')),
      nav('roles')]),
    session: () => card(BLUE, [
      '## Session et objectifs',
      `> **Horaires :** de ${hour(c.start)} à ${hour(c.end)}, fuseau ${c.tz}\n> **Objectif obligatoire :** ${fmt(c.mandatory)}\n> **Objectif rank-up :** ${fmt(c.rankupMin)}`,
      'La vérification se fait à la fin de la session. Les compteurs repartent de zéro à chaque nouvelle session.',
      foot,
    ], [row(b('qt_edit_session', 'Modifier horaires et objectifs', ButtonStyle.Primary)), row(tog('qt_t_rankup', c.rankup, 'Rank-up auto'), tog('qt_t_demote', c.demote, 'Rétrogradation'), tog('qt_t_dmResults', c.dmResults, 'MP de résultat')), nav('session')]),
    count: () => card(BLUE, [
      '## Ce qui compte',
      'Le temps compte en vocal dans un salon du serveur, jamais dans le salon AFK.',
      `**Salons ignorés :** ${c.ignored.length ? c.ignored.map(x => `<#${x}>`).join(' ') : 'aucun'}`,
      foot,
    ], [row(tog('qt_t_countDeaf', c.countDeaf, 'Compter si sourd'), tog('qt_t_countAlone', c.countAlone, 'Compter si seul')),
      row(new ChannelSelectMenuBuilder().setCustomId('qt_ignored').setPlaceholder('Salons ou catégories ignorés').setChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory).setMinValues(0).setMaxValues(20)),
      nav('count')]),
    joker: () => card(BLUE, [
      '## Jokers',
      `Un joker protège d’une rétrogradation. Il est utilisé tout seul quand le quota n’est pas validé.\n> **Gagné :** 1 toutes les ${fmt(c.jokerEvery)} de vocal en session\n> **Maximum :** ${c.jokerMax}`,
      `-# \`${require('./owner').guildPrefix(guild.id)}joker @membre 2\` donne des jokers, un nombre négatif en retire.`,
      foot,
    ], [row(tog('qt_t_joker', c.joker, 'Jokers'), b('qt_edit_joker', 'Modifier', ButtonStyle.Primary)), nav('joker')]),
    integ: () => card(BLUE, [
      '## Intégration',
      `Quand un membre reçoit un rôle staff pour la première fois, il reçoit le MP d’intégration et doit faire son objectif dans le délai.\n> **Objectif :** ${fmt(c.integMin)} en ${c.integHours}h\n> **En cas d’échec :** ${c.integRemove ? 'rôles staff retirés' : 'rien'}`,
      `**En intégration :** ${Object.entries(c.integs).filter(([, x]) => !x.done).map(([u, x]) => `<@${u}> (${fmt(x.mins)})`).join(', ') || 'personne'}`,
      foot,
    ], [row(tog('qt_t_integ', c.integ, 'Intégration'), tog('qt_t_integRemove', c.integRemove, 'Retirer si échec'), b('qt_edit_integ', 'Modifier', ButtonStyle.Primary)), nav('integ')]),
    salons: () => card(BLUE, [
      '## Salons et mentions',
      `> **Annonces (début et fin) :** ${chan(c.announce)}\n> **Résultats :** ${chan(c.logs)}\n> **Fils perso :** ${chan(c.threads)}\n> **Mentions :** ${[c.pingEveryone ? '@everyone' : null, ...c.ping.map(r => `<@&${r}>`)].filter(Boolean).join(' ') || 'aucune'}`,
      '-# Fils perso : chaque staff a un fil privé dans ce salon, avec sa progression mise à jour toutes les 5 minutes.',
      foot,
    ], [
      row(new ChannelSelectMenuBuilder().setCustomId('qt_c_announce').setPlaceholder('Salon des annonces').setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setMinValues(0).setMaxValues(1)),
      row(new ChannelSelectMenuBuilder().setCustomId('qt_c_logs').setPlaceholder('Salon des résultats').setChannelTypes(ChannelType.GuildText).setMinValues(0).setMaxValues(1)),
      row(new ChannelSelectMenuBuilder().setCustomId('qt_c_threads').setPlaceholder('Salon des fils perso').setChannelTypes(ChannelType.GuildText).setMinValues(0).setMaxValues(1)),
      row(new RoleSelectMenuBuilder().setCustomId('qt_ping').setPlaceholder('Rôles mentionnés dans les annonces').setMinValues(0).setMaxValues(5)),
      row(tog('qt_t_pingEveryone', c.pingEveryone, 'Mentionner @everyone'), b('qt_nav_home', 'Retour')),
    ]),
    msgs: () => card(BLUE, [
      '## Messages',
      Object.entries(MSG).map(([k, m]) => `**${m.label}** : ${c.msgs[k] ? 'modifié' : 'texte de base'}`).join('\n'),
      '-# Variables : {obligatoire} {rankup} {debut} {fin} {objectif} {delai} {fin_delai} {temps} {membre} {minutes} {action} {grade} {prefix} {serveur}',
      foot,
    ], [
      row(new StringSelectMenuBuilder().setCustomId('qt_msg').setPlaceholder('Modifier un message').addOptions(Object.entries(MSG).map(([k, m]) => ({ label: m.label, value: k })))),
      row(new StringSelectMenuBuilder().setCustomId('qt_msgview').setPlaceholder('Voir un message').addOptions(Object.entries(MSG).map(([k, m]) => ({ label: m.label, value: k })))),
      row(new StringSelectMenuBuilder().setCustomId('qt_msgreset').setPlaceholder('Remettre le texte de base').addOptions(Object.entries(MSG).map(([k, m]) => ({ label: m.label, value: k })))),
      nav('msgs')]),
  };
  return (P[sec] || P.home)();
}

async function command(i) {
  if (!admin(i)) return i.reply(NEED);
  return i.reply({ components: [panel(i.guild)], flags: V2, allowedMentions: { parse: [] } });
}

const SECTION_OF = { qt_staff: 'roles', qt_grades: 'roles', qt_bottom: 'roles', qt_ignored: 'count', qt_ping: 'salons' };
const TOGGLES = { rankup: 'session', demote: 'session', dmResults: 'session', countDeaf: 'count', countAlone: 'count', joker: 'joker', integ: 'integ', integRemove: 'integ', pingEveryone: 'salons' };

async function onInteraction(i) {
  if (!admin(i)) return i.reply(NEED);
  const c = conf(i.guildId);
  const id = i.customId;
  const up = (sec, note) => i.update({ components: [panel(i.guild, sec, note)], flags: V2, allowedMentions: { parse: [] } });
  const save = (sec, note) => { store.save(); return up(sec, note); };

  if (id === 'qt_nav') return up(i.values[0]);
  if (id === 'qt_nav_home') return up('home');
  if (id === 'qt_on') { c.on = !c.on; if (c.on) start(i.client); return save('home', c.on ? 'Quota activé. Le temps est compté chaque minute.' : 'Quota désactivé.'); }
  if (id === 'qt_preview') return i.reply({ components: [progressCard(i.guild, c, i.user.id)], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (id === 'qt_staff') { c.staffRoles = [...i.values]; return save('roles', 'Rôles staff enregistrés.'); }
  if (id === 'qt_grades') { c.grades = [...i.values]; return save('roles', 'Grades enregistrés.'); }
  if (id === 'qt_bottom') { c.bottom = c.bottom === 'remove' ? 'keep' : 'remove'; return save('roles'); }
  if (id === 'qt_ignored') { c.ignored = [...i.values]; return save('count', 'Salons ignorés enregistrés.'); }
  if (id === 'qt_ping') { c.ping = [...i.values]; return save('salons', 'Mentions enregistrées.'); }
  if (id.startsWith('qt_c_')) { c[id.slice(5)] = i.values[0] || null; return save('salons', 'Salon enregistré.'); }
  if (id.startsWith('qt_t_')) { const k = id.slice(5); if (k in TOGGLES) { c[k] = !c[k]; return save(TOGGLES[k]); } }

  if (id === 'qt_edit_session') return i.showModal(modal('qt_m_session', 'Session et objectifs', [
    ['Heure de début (0 à 23)', short('start', true, { max: 2, value: c.start })],
    ['Heure de fin (0 à 23)', short('end', true, { max: 2, value: c.end })],
    ['Objectif obligatoire (minutes)', short('mandatory', true, { max: 4, value: c.mandatory })],
    ['Objectif rank-up (minutes)', short('rankupMin', true, { max: 4, value: c.rankupMin })],
    ['Fuseau horaire', short('tz', true, { max: 40, value: c.tz })],
  ]));
  if (id === 'qt_edit_joker') return i.showModal(modal('qt_m_joker', 'Jokers', [
    ['Minutes de vocal pour un joker', short('jokerEvery', true, { max: 4, value: c.jokerEvery })],
    ['Nombre maximum de jokers', short('jokerMax', true, { max: 2, value: c.jokerMax })],
  ]));
  if (id === 'qt_edit_integ') return i.showModal(modal('qt_m_integ', 'Intégration', [
    ['Objectif (minutes)', short('integMin', true, { max: 4, value: c.integMin })],
    ['Délai (heures)', short('integHours', true, { max: 3, value: c.integHours })],
  ]));
  if (id.startsWith('qt_m_') && id !== 'qt_m_msg') {
    const num = (k, a, z) => { const n = parseInt(i.fields.getTextInputValue(k), 10); return Number.isFinite(n) ? Math.min(z, Math.max(a, n)) : c[k]; };
    if (id === 'qt_m_session') {
      const start = num('start', 0, 23), end = num('end', 0, 23);
      if (start === end) return i.reply({ components: [card(RED, ['Le début et la fin doivent être différents.'])], flags: V2 | MessageFlags.Ephemeral });
      let tz = i.fields.getTextInputValue('tz').trim();
      try { new Intl.DateTimeFormat('fr', { timeZone: tz }); } catch { tz = c.tz; }
      Object.assign(c, { start, end, tz, mandatory: num('mandatory', 1, 1440), rankupMin: num('rankupMin', 1, 1440) });
      return save('session', 'Enregistré. Les nouveaux horaires comptent à la prochaine session.');
    }
    if (id === 'qt_m_joker') { Object.assign(c, { jokerEvery: num('jokerEvery', 10, 10000), jokerMax: num('jokerMax', 1, 99) }); return save('joker', 'Enregistré.'); }
    if (id === 'qt_m_integ') { Object.assign(c, { integMin: num('integMin', 1, 10000), integHours: num('integHours', 1, 720) }); return save('integ', 'Enregistré.'); }
  }
  if (id === 'qt_msg') {
    const k = i.values[0], m = msgOf(c, k);
    return i.showModal(modal(`qt_m_msg:${k}`, MSG[k].label, [
      ['Titre', short('title', true, { max: 100, value: m.title })],
      ['Texte', paragraph('body', true, { max: 3000, value: m.body })],
    ]));
  }
  if (id.startsWith('qt_m_msg:')) {
    const k = id.split(':')[1];
    c.msgs[k] = { title: i.fields.getTextInputValue('title').trim(), body: i.fields.getTextInputValue('body').trim() };
    return save('msgs', `${MSG[k].label} enregistré.`);
  }
  if (id === 'qt_msgview') {
    const k = i.values[0];
    const until = Date.now() + c.integHours * 3600_000;
    return i.reply({ components: [msgCard(c, i.guild, k, { fin_delai: `${t(until)} (${t(until, 'R')})`, temps: fmt(42), minutes: 42, obligatoire_min: c.mandatory, membre: `<@${i.user.id}>`, action: ', mais est déjà au grade le plus bas. Aucune action effectuée.', grade: 'suivant' }, BLUE, k === 'start' || k === 'end')], flags: V2 | MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  if (id === 'qt_msgreset') { delete c.msgs[i.values[0]]; return save('msgs', 'Texte de base remis.'); }
}

module.exports = { command, progression, joker, heures, onInteraction, onMemberUpdate, start, _test: { sessionAt, inWindow, parts, progressCard, tickGuild, endSession, conf } };
