// Toutes les commandes du bot Stats : une seule liste sert aux commandes slash, aux commandes préfixe, à l'aide et aux boutons.
// Boutons et menus : sx:<commande>:<auteur>:<état...>:<action>. Seule la personne qui a lancé la commande peut s'en servir.
const { ChannelType, SlashCommandBuilder } = require('discord.js');
const t = require('./tracker');
const ui = require('./ui');
const render = require('./render');
const fond = require('./fond');

const { nf, dur, plural, pct, move, btn, buttons, select, periodSelect, screen } = ui;
const P = p => ui.days(p);
const PL = p => ui.periodLabel(p).toLowerCase();
const at = (k, n) => `<@${k}>${n ? ` ${n}` : ''}`;
const sorted = (all, i) => Object.entries(all).filter(([, a]) => (a[i] || 0) > 0).sort((x, y) => y[1][i] - x[1][i]);
const rankOf = (all, id, i) => ((all[id]?.[i] || 0) > 0 ? 1 + Object.values(all).filter(a => (a[i] || 0) > all[id][i]).length : null);
const val = (i, v) => (i === 0 ? plural(v, 'message') : dur(v));
const avatar = m => m?.displayAvatarURL?.({ extension: 'png', size: 128 }) || null;
const score = a => (a ? a[4] / 60 + (a[0] + a[1]) * 3 + (a[2] + a[3]) * 2 : 0);
const index = s => Math.min(100, Math.round(100 * (1 - Math.exp(-s / 250))));
// Les échanges vus depuis uid : [réponses envoyées, reçues, mentions envoyées, reçues, vocal ensemble].
function side(key, a, uid) { return key.startsWith(`${uid}|`) ? [a[0], a[1], a[2], a[3], a[4]] : [a[1], a[0], a[3], a[2], a[4]]; }
function partners(gid, uid, n, decal = 0) {
  const out = {};
  for (const [k, a] of Object.entries(t.pairs(gid, n, decal))) {
    const [x, y] = k.split('|');
    if (x !== uid && y !== uid) continue;
    out[x === uid ? y : x] = side(k, a, uid);
  }
  return out;
}
function bestDay(gid, uid, i) {
  let best = null;
  for (const k of t.lastDays(t.KEEP_DAYS)) { const v = t.day0(gid, k)?.u?.[uid]?.[i] || 0; if (v && (!best || v > best[1])) best = [k, v]; }
  return best;
}
const hourName = h => `${h} h - ${(h + 1) % 24} h`;
const peaks = (hours, unit) => {
  const top = hours.map((v, h) => [h, v]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return top.length ? top.map(([h, v]) => `${hourName(h)} : ${unit(v)}`).join('\n') : 'Pas encore assez de données.';
};
async function member(g, id) { return g.members.cache.get(id) || g.members.fetch(id).catch(() => null); }
const memberName = m => m?.displayName || m?.user?.username || 'Membre';

// ---------- La liste des commandes ----------
const PERIOD_OPT = { f: 'p', name: 'periode', type: 'choice', desc: 'La période', choices: [['1', 'Aujourd’hui'], ['7', '7 jours'], ['14', '14 jours'], ['30', '30 jours'], ['90', '90 jours'], ['all', 'Depuis le début']] };
const PERIOD_SHORT = { ...PERIOD_OPT, choices: PERIOD_OPT.choices.filter(([v]) => v !== 'all') };
const USER_OPT = { f: 'm', name: 'membre', type: 'user', desc: 'Le membre (toi par défaut)' };

const C = {};
const def = (name, o) => { C[name] = { name, ...o }; };

// ----- Statistiques -----
def('stats', {
  cat: 'stats', alias: ['u', 'user'], desc: 'Statistiques complètes d’un membre : messages, vocal, classements, salons favoris, activité',
  usage: '[membre]', opts: [USER_OPT], fields: ['m', 'page'], defaults: { page: 'g' },
  async build(g, st) {
    const m = await member(g, st.m);
    if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const tabs = [['g', 'Général'], ['m', 'Messages'], ['v', 'Vocal'], ['r', 'Classements']];
    return ui.picture(await render.user(m, st.page), [select(id('stats', st, 's.page'), 'Ce que montre l’image', tabs, st.page)]);
  },
});
def('profile', {
  cat: 'stats', alias: ['p', 'profil'], desc: 'Carte de profil : ancienneté, cumuls, classements, records, régularité',
  usage: '[membre]', opts: [USER_OPT], fields: ['m'],
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, tot = t.total(gid), a = tot[uid] || [0, 0, 0];
    const bm = bestDay(gid, uid, 0), bv = bestDay(gid, uid, 1), rec = t.records(gid, uid), sk = t.userStreaks(gid, uid), act = t.activeDays(gid, uid, 30);
    const seniority = m.joinedTimestamp ? Math.floor((Date.now() - m.joinedTimestamp) / 86400000) : null;
    const n = Object.keys(tot).length;
    return screen({
      title: memberName(m), sub: `Profil sur ${g.name}`, thumb: avatar(m),
      blocks: [
        `**Compte créé le :** ${ui.date(m.user.createdTimestamp)}\n**Arrivée sur le serveur :** ${m.joinedTimestamp ? ui.date(m.joinedTimestamp) : '*inconnue*'}${seniority !== null ? `\n**Ancienneté :** ${plural(seniority, 'jour')}` : ''}`,
        `### Cumuls\n**Messages :** ${nf(a[0])}\n**Vocal :** ${dur(a[1])}\n**Stream :** ${dur(a[2])}`,
        `### Classements\n**Messages :** ${rankOf(tot, uid, 0) ? `#${rankOf(tot, uid, 0)} sur ${nf(n)}` : '*pas classé*'}\n**Vocal :** ${rankOf(tot, uid, 1) ? `#${rankOf(tot, uid, 1)} sur ${nf(n)}` : '*pas classé*'}`,
        `### Records\nMeilleur jour en messages : ${bm ? `**${nf(bm[1])}** le ${ui.dayLabel(bm[0])}` : '*aucun*'}\nMeilleur jour en vocal : ${bv ? `**${dur(bv[1])}** le ${ui.dayLabel(bv[0])}` : '*aucun*'}\nPlus longue session vocale : ${rec.voice ? `**${dur(rec.voice[0])}**` : '*aucun*'}\nPlus longue série : **${plural(sk.best, 'jour')}**`,
        `### Régularité\nActif **${act}** jours sur les 30 derniers (${Math.round((act / 30) * 100)} %)\nSérie en cours : **${plural(sk.cur, 'jour')}**`,
      ],
      foot: `Données depuis le ${t.since(gid) ? ui.dayLabel(t.since(gid)) : 'aujourd’hui'}`,
    });
  },
});
def('activity', {
  cat: 'stats', alias: ['act', 'activite'], desc: 'Activité récente : 24 h, 7 jours, sessions vocales, salons, heures d’activité',
  usage: '[membre]', opts: [USER_OPT], fields: ['m'],
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, d1 = t.users(gid, 1)[uid] || [0, 0, 0], d7 = t.users(gid, 7)[uid] || [0, 0, 0];
    const sess = t.sessions(gid, uid).slice(0, 5).map(([s, e, cid]) => `<#${cid}> : ${e ? dur((e - s) / 1000) : `${dur((Date.now() - s) / 1000)}, en cours`}, le ${ui.time(s)}`);
    const uc = t.userChannels(gid, uid, 7);
    const tm = sorted(uc, 0).slice(0, 3).map(([c, a]) => `<#${c}> : ${plural(a[0], 'message')}`), tv = sorted(uc, 1).slice(0, 3).map(([c, a]) => `<#${c}> : ${dur(a[1])}`);
    return screen({
      title: memberName(m), sub: 'Activité récente', thumb: avatar(m),
      blocks: [
        `### Dernières 24 heures\nMessages : **${nf(t.last24(gid, uid))}**\nVocal aujourd’hui : **${dur(d1[1])}**`,
        `### 7 derniers jours\nMessages : **${nf(d7[0])}**\nVocal : **${dur(d7[1])}**\nStream : **${dur(d7[2])}**\nJours actifs : **${t.activeDays(gid, uid, 7)}** sur 7`,
        `### Sessions vocales récentes\n${sess.join('\n') || 'Aucune session pour le moment.'}`,
        `### Salons sur 7 jours\n${[...tm, ...tv].join('\n') || 'Aucune donnée.'}`,
        `### Heures d’activité sur 14 jours\n${peaks(t.hoursOf(gid, 14, { uid }), v => plural(v, 'message'))}`,
      ],
    });
  },
});
def('historique', {
  cat: 'stats', alias: ['hist', 'history'], desc: 'Historique par jour, semaine ou mois : messages, vocal, sessions, classements',
  usage: '[membre] [jour|semaine|mois]', opts: [USER_OPT, { f: 'v', name: 'vue', type: 'choice', desc: 'Par jour, semaine ou mois', choices: [['j', 'Par jour'], ['s', 'Par semaine'], ['mo', 'Par mois']], words: { jour: 'j', jours: 'j', semaine: 's', semaines: 's', mois: 'mo' } }],
  fields: ['m', 'v'], defaults: { v: 'j' },
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, lines = [];
    const line = (label, all) => { const a = all[uid] || [0, 0]; const r = rankOf(all, uid, 0); return `**${label}** : ${plural(a[0], 'message')}, ${dur(a[1])}${r ? `, rang #${r}` : ''}`; };
    if (st.v === 'j') for (const k of t.lastDays(14).reverse()) lines.push(line(ui.dayLabel(k), t.day0(gid, k)?.u || {}));
    else if (st.v === 's') for (let w = 0; w < 8; w++) { const first = t.lastDays(7, Date.now(), w * 7)[0]; lines.push(line(w ? `Semaine du ${ui.dayLabel(first)}` : 'Ces 7 derniers jours', t.users(gid, 7, w * 7))); }
    else for (const k of Object.keys(t.months(gid)).sort().reverse().slice(0, 6)) lines.push(line(new Date(`${k}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }), t.months(gid)[k].u));
    return screen({
      title: memberName(m), sub: `Historique ${{ j: 'par jour', s: 'par semaine', mo: 'par mois' }[st.v]}`, thumb: avatar(m),
      blocks: [lines.join('\n') || 'Aucune donnée.'],
      rows: [select(id('historique', st, 's.v'), 'Vue', [['j', 'Par jour', '14 derniers jours'], ['s', 'Par semaine', '8 dernières semaines'], ['mo', 'Par mois', '6 derniers mois']], st.v)],
    });
  },
});
def('records', {
  cat: 'stats', alias: ['rec'], desc: 'Records personnels (messages, sessions vocales, séries, meilleurs rangs) et records du serveur',
  usage: '[membre]', opts: [USER_OPT], fields: ['m'],
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, rec = t.records(gid, uid), sk = t.userStreaks(gid, uid);
    let bestRank = null, dayM = null, dayV = null, topUser = null;
    for (const k of t.lastDays(t.KEEP_DAYS)) {
      const u = t.day0(gid, k)?.u; if (!u) continue;
      const r = rankOf(u, uid, 0); if (r && (!bestRank || r < bestRank[1])) bestRank = [k, r];
      let sm = 0, sv = 0; for (const [who, a] of Object.entries(u)) { sm += a[0] || 0; sv += a[1] || 0; if (!topUser || (a[0] || 0) > topUser[2]) topUser = [k, who, a[0] || 0]; }
      if (!dayM || sm > dayM[1]) dayM = [k, sm]; if (!dayV || sv > dayV[1]) dayV = [k, sv];
    }
    const bm = bestDay(gid, uid, 0), bv = bestDay(gid, uid, 1), sr = t.serverRecords(gid);
    return screen({
      title: memberName(m), sub: 'Records', thumb: avatar(m),
      blocks: [
        `### Records personnels\nPlus de messages en un jour : ${bm ? `**${nf(bm[1])}** le ${ui.dayLabel(bm[0])}` : '*aucun*'}\nPlus de vocal en un jour : ${bv ? `**${dur(bv[1])}** le ${ui.dayLabel(bv[0])}` : '*aucun*'}\nPlus longue session vocale : ${rec.voice ? `**${dur(rec.voice[0])}** le ${ui.dayLabel(rec.voice[1])}` : '*aucun*'}\nPlus longue série : **${plural(sk.best, 'jour')}**\nMeilleur rang du jour : ${bestRank ? `**#${bestRank[1]}** le ${ui.dayLabel(bestRank[0])}` : '*aucun*'}`,
        `### Records du serveur\nJournée la plus active : ${dayM?.[1] ? `**${plural(dayM[1], 'message')}** le ${ui.dayLabel(dayM[0])}` : '*aucun*'}\nPlus de vocal en un jour : ${dayV?.[1] ? `**${dur(dayV[1])}** le ${ui.dayLabel(dayV[0])}` : '*aucun*'}\nPlus de membres en vocal en même temps : ${sr.vmax ? `**${nf(sr.vmax[0])}** le ${ui.dayLabel(sr.vmax[1])}` : '*aucun*'}\nPlus de messages d’un membre en un jour : ${topUser?.[2] ? `${at(topUser[1])}, **${nf(topUser[2])}** le ${ui.dayLabel(topUser[0])}` : '*aucun*'}`,
      ],
      foot: `Records calculés sur les ${t.KEEP_DAYS} derniers jours`,
    });
  },
});
def('progression', {
  cat: 'stats', alias: ['prog'], desc: 'Progression sur la période comparée à la période d’avant : messages, vocal, jours actifs, rangs',
  usage: '[membre] [7|14|30]', opts: [USER_OPT, { ...PERIOD_SHORT, choices: PERIOD_SHORT.choices.filter(([v]) => ['7', '14', '30'].includes(v)) }], fields: ['m', 'p'], defaults: { p: '7' },
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, n = P(st.p), now = t.users(gid, n), before = t.users(gid, n, n);
    const a = now[uid] || [0, 0, 0], b = before[uid] || [0, 0, 0], da = t.activeDays(gid, uid, n), db = t.activeDays(gid, uid, n, n);
    const r = (all, i) => rankOf(all, uid, i);
    const rk = i => { const x = r(now, i), y = r(before, i); return `${x ? `#${x}` : '*pas classé*'}${x && y ? ` (${move(x, y)} place${Math.abs(y - x) > 1 ? 's' : ''})` : ''}`; };
    return screen({
      title: memberName(m), sub: `Progression sur ${PL(st.p)}, comparée aux ${n} jours d’avant`, thumb: avatar(m),
      blocks: [
        `Messages : **${nf(a[0])}** contre ${nf(b[0])} (${pct(a[0], b[0])})\nVocal : **${dur(a[1])}** contre ${dur(b[1])} (${pct(a[1], b[1])})\nStream : **${dur(a[2])}** contre ${dur(b[2])} (${pct(a[2], b[2])})\nJours actifs : **${da}** contre ${db}`,
        `### Rangs\nMessages : **${rk(0)}**\nVocal : **${rk(1)}**`,
      ],
      rows: [select(id('progression', st, 's.p'), 'Période', [['7', '7 jours'], ['14', '14 jours'], ['30', '30 jours']], st.p)],
    });
  },
});
def('recap', {
  cat: 'stats', alias: ['recap', 'semaine'], desc: 'Résumé de la semaine : totaux, meilleur jour, salon favori, partenaire, comparaison',
  usage: '[membre]', opts: [USER_OPT], fields: ['m'],
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, now = t.users(gid, 7), before = t.users(gid, 7, 7), a = now[uid] || [0, 0, 0], b = before[uid] || [0, 0, 0];
    const s = t.series(gid, 7, uid), best = s.reduce((x, d) => (d[1] + d[2] / 60 > x[1] + x[2] / 60 ? d : x), s[0]);
    const uc = t.userChannels(gid, uid, 7), fav = sorted(uc, 0)[0], favV = sorted(uc, 1)[0];
    const pt = Object.entries(partners(gid, uid, 7)).sort((x, y) => score(y[1]) - score(x[1]))[0];
    return screen({
      title: memberName(m), sub: 'Ta semaine en résumé', thumb: avatar(m),
      blocks: [
        `**Messages :** ${nf(a[0])} (${pct(a[0], b[0])} par rapport à la semaine d’avant)\n**Vocal :** ${dur(a[1])} (${pct(a[1], b[1])})\n**Jours actifs :** ${t.activeDays(gid, uid, 7)} sur 7\n**Rang messages :** ${rankOf(now, uid, 0) ? `#${rankOf(now, uid, 0)}` : '*pas classé*'}\n**Rang vocal :** ${rankOf(now, uid, 1) ? `#${rankOf(now, uid, 1)}` : '*pas classé*'}`,
        `**Meilleur jour :** ${best && (best[1] || best[2]) ? `${ui.dayLabel(best[0])}, ${plural(best[1], 'message')} et ${dur(best[2])} de vocal` : '*aucun*'}\n**Salon favori :** ${fav ? `<#${fav[0]}> (${plural(fav[1][0], 'message')})` : '*aucun*'}\n**Salon vocal favori :** ${favV ? `<#${favV[0]}> (${dur(favV[1][1])})` : '*aucun*'}\n**Partenaire de la semaine :** ${pt && score(pt[1]) ? at(pt[0]) : '*aucun*'}`,
      ],
    });
  },
});
def('wrapped', {
  cat: 'stats', alias: ['wrapped', 'annee'], desc: 'Ton année sur le serveur : totaux, meilleur mois, salons et personnes préférés',
  usage: '[membre]', opts: [USER_OPT], fields: ['m'],
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const gid = g.id, uid = m.id, year = t.dayKey().slice(0, 4), mo = t.months(gid);
    const keys = Object.keys(mo).filter(k => k.startsWith(year)).sort();
    const sum = [0, 0, 0, 0], all = {}, chans = {};
    let best = null;
    for (const k of keys) {
      const a = mo[k].u[uid] || [0, 0, 0, 0];
      a.forEach((v, i) => { sum[i] += v || 0; });
      if (!best || a[0] + a[1] / 60 > best[1]) best = [k, a[0] + a[1] / 60, a];
      for (const [who, x] of Object.entries(mo[k].u)) { const o = all[who] || (all[who] = [0, 0]); o[0] += x[0] || 0; o[1] += x[1] || 0; }
      for (const [c, x] of Object.entries(mo[k].uc?.[uid] || {})) { const o = chans[c] || (chans[c] = [0, 0]); o[0] += x[0]; o[1] += x[1]; }
    }
    const tm = sorted(chans, 0).slice(0, 3).map(([c, a]) => `<#${c}> : ${plural(a[0], 'message')}`), tv = sorted(chans, 1).slice(0, 2).map(([c, a]) => `<#${c}> : ${dur(a[1])}`);
    const pts = Object.entries(partners(gid, uid, t.KEEP_DAYS)).sort((x, y) => score(y[1]) - score(x[1])).slice(0, 3).filter(([, a]) => score(a));
    const monthName = k => new Date(`${k}-15T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long' });
    return screen({
      title: `${memberName(m)}, ton année ${year}`, sub: `Sur ${g.name}`, thumb: avatar(m),
      blocks: [
        `Messages : **${nf(sum[0])}**\nVocal : **${dur(sum[1])}**\nStream : **${dur(sum[2])}**\nJours actifs : **${nf(sum[3])}**\nRang de l’année : messages **${rankOf(all, uid, 0) ? `#${rankOf(all, uid, 0)}` : '*pas classé*'}**, vocal **${rankOf(all, uid, 1) ? `#${rankOf(all, uid, 1)}` : '*pas classé*'}**`,
        `Meilleur mois : ${best && best[1] ? `**${monthName(best[0])}**, ${plural(best[2][0], 'message')} et ${dur(best[2][1])} de vocal` : '*aucun*'}`,
        `### Salons préférés\n${[...tm, ...tv].join('\n') || 'Aucune donnée.'}`,
        `### Les personnes avec qui tu as le plus parlé\n${pts.map(([o], k) => `**${k + 1}.** ${at(o)}`).join('\n') || 'Aucune donnée.'}`,
      ],
      foot: keys.length ? `Données de ${monthName(keys[0])} à aujourd’hui` : 'Pas encore de données cette année',
    });
  },
});

// ----- Classements -----
const KINDS = [['m', 'Messages'], ['v', 'Vocal'], ['d', 'Duo']];
def('top', {
  cat: 'top', alias: ['t'], desc: 'Top du serveur en image : messages, vocal et duos',
  usage: '[messages|vocal|duo] [période]', opts: [{ f: 'k', name: 'type', type: 'choice', desc: 'Messages, vocal ou duos', choices: KINDS, words: { messages: 'm', msg: 'm', vocal: 'v', voc: 'v', duo: 'd', duos: 'd' } }, PERIOD_SHORT],
  fields: ['k', 'p', 'n'], defaults: { k: 'm', p: '7', n: '10' },
  async build(g, st) {
    const image = await render.top(g, { kind: st.k, days: P(st.p), size: Number(st.n) || 10, label: ui.periodLabel(st.p) });
    return ui.picture(image, [
      select(id('top', st, 's.k'), 'Messages, vocal ou duos', KINDS, st.k),
      periodSelect(id('top', st, 's.p'), st.p, ['1', '7', '14', '30', '90']),
      select(id('top', st, 's.n'), 'Taille', [['5', 'TOP 5'], ['10', 'TOP 10'], ['15', 'TOP 15'], ['20', 'TOP 20']], st.n),
    ]);
  },
});
const LB = [['m', 'Messages', 0], ['v', 'Vocal', 1], ['s', 'Stream', 2]];
def('leaderboard', {
  cat: 'top', alias: ['lb', 'classement'], desc: 'Classement complet : pages, recherche, ta position, évolution, période',
  usage: '[messages|vocal|stream] [période]', opts: [{ f: 'k', name: 'type', type: 'choice', desc: 'Messages, vocal ou stream', choices: LB.map(([v, l]) => [v, l]), words: { messages: 'm', vocal: 'v', stream: 's' } }, PERIOD_OPT],
  fields: ['k', 'p', 'pg'], defaults: { k: 'm', p: '14', pg: '0' },
  async build(g, st) {
    const [, label, i] = LB.find(([v]) => v === st.k) || LB[0];
    const n = P(st.p), all = t.users(g.id, n), prev = n === 'all' ? null : t.users(g.id, n, n);
    const rows = sorted(all, i), pages = Math.max(1, Math.ceil(rows.length / 10));
    const mine = rows.findIndex(([u]) => u === st.by);
    const pg = Math.min(Math.max(0, st.pg === 'me' ? Math.floor(mine / 10) : Number(st.pg) || 0), pages - 1);
    const lines = rows.slice(pg * 10, pg * 10 + 10).map(([u, a], k) => {
      const r = pg * 10 + k + 1, mv = prev ? move(r, rankOf(prev, u, i)) : '';
      return `**${r}.** ${at(u)} : ${i ? dur(a[i]) : plural(a[i], 'message')}${mv ? `  (${mv})` : ''}${u === st.by ? ' **(toi)**' : ''}`;
    });
    st.pg = String(pg);
    return screen({
      title: `Classement ${label.toLowerCase()}`, sub: `${g.name}, ${PL(st.p)}`,
      blocks: [lines.join('\n') || 'Aucune donnée sur la période.', `Ta position : ${mine >= 0 ? `**#${mine + 1}** sur ${nf(rows.length)}` : 'pas classé sur la période'}`],
      foot: `Page ${pg + 1} sur ${pages}${prev ? '. Entre parenthèses : places gagnées ou perdues par rapport à la période d’avant' : ''}`,
      rows: [
        select(id('leaderboard', { ...st, pg: '0' }, 's.k'), 'Messages, vocal ou stream', LB.map(([v, l]) => [v, l]), st.k),
        periodSelect(id('leaderboard', { ...st, pg: '0' }, 's.p'), st.p),
        buttons([
          btn(id('leaderboard', st, `b.pg.${pg - 1}`), 'Précédent', { off: pg === 0 }),
          btn(id('leaderboard', st, `b.pg.${pg + 1}`), 'Suivant', { off: pg >= pages - 1 }),
          // « me » et pas le numéro : la même page que « Suivant » donnerait deux boutons identiques, refusés par Discord.
          btn(id('leaderboard', st, 'b.pg.me'), 'Ma position', { off: mine < 0 }),
          btn(id('leaderboard', st, 'find'), 'Rechercher'),
        ]),
      ],
    });
  },
});

// ----- Social -----
const TWO = [{ f: 'a', name: 'membre', type: 'user', desc: 'Le premier membre' }, { f: 'b', name: 'autre', type: 'user', desc: 'Le deuxième membre (toi par défaut)' }];
def('compare', {
  cat: 'social', alias: ['vs', 'comparer'], desc: 'Compare deux membres : messages, vocal, stream, moyennes, jours actifs, classements',
  usage: '<membre> [autre membre] [période]', opts: [...TWO, PERIOD_SHORT], fields: ['a', 'b', 'p'], defaults: { p: '14' }, two: true,
  async build(g, st) {
    const gid = g.id, n = P(st.p), all = t.users(gid, n), A = all[st.a] || [0, 0, 0], B = all[st.b] || [0, 0, 0];
    const da = t.activeDays(gid, st.a, n), db = t.activeDays(gid, st.b, n);
    const ra = i => rankOf(all, st.a, i), rb = i => rankOf(all, st.b, i);
    const lead = [A[0] > B[0], A[1] > B[1], da > db].filter(Boolean).length, lead2 = [B[0] > A[0], B[1] > A[1], db > da].filter(Boolean).length;
    const line = (label, x, y, f) => `**${label}**\n${f(x)} contre ${f(y)}`;
    return screen({
      title: 'Comparaison', sub: `${at(st.a)} contre ${at(st.b)}, ${PL(st.p)}`,
      blocks: [
        [line('Messages', A[0], B[0], nf), line('Vocal', A[1], B[1], dur), line('Stream', A[2], B[2], dur)].join('\n'),
        [line('Messages par jour', A[0] / n, B[0] / n, v => v.toLocaleString('fr-FR', { maximumFractionDigits: 1 })), line('Vocal par jour', A[1] / n, B[1] / n, dur), line('Jours actifs', da, db, nf)].join('\n'),
        [line('Rang messages', ra(0), rb(0), r => (r ? `#${r}` : '*pas classé*')), line('Rang vocal', ra(1), rb(1), r => (r ? `#${r}` : '*pas classé*'))].join('\n'),
        lead === lead2 ? 'Égalité sur les trois points principaux.' : `${at(lead > lead2 ? st.a : st.b)} est devant sur ${Math.max(lead, lead2)} des 3 points principaux (messages, vocal, jours actifs).`,
      ],
      rows: [periodSelect(id('compare', st, 's.p'), st.p, ['1', '7', '14', '30', '90'])],
    });
  },
});
def('flammes', {
  cat: 'social', alias: ['fl', 'flames'], desc: 'Flammes d’un membre : jours d’affilée d’échanges avec chaque personne',
  usage: '[membre]', opts: [USER_OPT], fields: ['m'],
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const all = Object.entries(t.flames(g.id, m.id));
    const on = all.filter(([, f]) => f.cur > 0).sort((a, b) => b[1].cur - a[1].cur || b[1].best - a[1].best).slice(0, 15);
    const off = all.filter(([, f]) => !f.cur).sort((a, b) => b[1].best - a[1].best).slice(0, 5);
    return screen({
      title: memberName(m), sub: 'Flammes', thumb: avatar(m),
      blocks: [
        `### En cours\n${ui.list(on.map(([o, f]) => `${at(o)} : **${plural(f.cur, 'jour')}** d’affilée (record ${plural(f.best, 'jour')})`), 'Aucune flamme en cours.')}`,
        off.length ? `### Éteintes\n${off.map(([o, f]) => `${at(o)} : record ${plural(f.best, 'jour')}`).join('\n')}` : null,
      ],
      foot: 'Une flamme compte un jour dès qu’il y a une réponse, une mention ou 5 minutes de vocal ensemble.',
    });
  },
});
def('duo', {
  cat: 'social', alias: ['pair'], desc: 'Analyse d’un duo : vocal partagé, réponses, mentions, flammes et indice d’interaction',
  usage: '<membre> [autre membre] [période]', opts: [...TWO, PERIOD_SHORT], fields: ['a', 'b', 'p'], defaults: { p: '30' }, two: true,
  async build(g, st) {
    const gid = g.id, n = P(st.p), all = t.pairs(gid, n), key = t.pairKey(st.a, st.b)[0];
    const x = all[key] ? side(key, all[key], st.a) : [0, 0, 0, 0, 0], fl = t.flameOf(gid, st.a, st.b);
    const ranked = Object.entries(all).sort((p, q) => score(q[1]) - score(p[1])), pos = ranked.findIndex(([k]) => k === key);
    const sc = score(x);
    return screen({
      title: 'Duo', sub: `${at(st.a)} et ${at(st.b)}, ${PL(st.p)}`,
      blocks: [
        `Vocal ensemble : **${dur(x[4])}**\nRéponses de ${at(st.a)} à ${at(st.b)} : **${nf(x[0])}**\nRéponses de ${at(st.b)} à ${at(st.a)} : **${nf(x[1])}**\nMentions : **${nf(x[2])}** et **${nf(x[3])}**`,
        `Flamme : **${plural(fl.cur, 'jour')}** d’affilée (record ${plural(fl.best, 'jour')})\nIndice d’interaction : **${index(sc)} sur 100**\nRang du duo : ${pos >= 0 && sc ? `**#${pos + 1}** sur ${nf(ranked.length)}` : '*aucun*'}`,
      ],
      foot: 'L’indice monte avec le vocal partagé, les réponses et les mentions.',
      rows: [periodSelect(id('duo', st, 's.p'), st.p, ['1', '7', '14', '30', '90'])],
    });
  },
});
def('friends', {
  cat: 'social', alias: ['amis'], desc: 'Les membres avec qui tu échanges le plus : vocal, messages, flammes, évolution',
  usage: '[membre] [période]', opts: [USER_OPT, PERIOD_SHORT], fields: ['m', 'p'], defaults: { p: '30' },
  async build(g, st) {
    const m = await member(g, st.m); if (!m) return ui.note('Ce membre ne fait plus partie du serveur.');
    const n = P(st.p), now = Object.entries(partners(g.id, m.id, n)).filter(([, a]) => score(a) > 0).sort((a, b) => score(b[1]) - score(a[1]));
    const before = Object.entries(partners(g.id, m.id, n, n)).filter(([, a]) => score(a) > 0).sort((a, b) => score(b[1]) - score(a[1])).map(([o]) => o);
    const lines = now.slice(0, 10).map(([o, a], k) => {
      const f = t.flameOf(g.id, m.id, o).cur, was = before.indexOf(o);
      return `${at(o)} : ${dur(a[4])} de vocal, ${plural(a[0] + a[1] + a[2] + a[3], 'échange')}${f ? `, flamme ${plural(f, 'jour')}` : ''}  (${was < 0 ? 'nouveau' : move(k + 1, was + 1)})`;
    });
    return screen({
      title: memberName(m), sub: `Amis, ${PL(st.p)}`, thumb: avatar(m),
      blocks: [ui.list(lines, 'Aucun échange sur la période.')],
      foot: 'Échanges : réponses et mentions dans les deux sens. Entre parenthèses : l’évolution des places.',
      rows: [periodSelect(id('friends', st, 's.p'), st.p, ['7', '14', '30', '90'])],
    });
  },
});

// ----- Serveur -----
def('serveur', {
  cat: 'server', alias: ['s', 'server'], desc: 'Statistiques du serveur : membres actifs, messages, vocal, salons, pics et croissance',
  usage: '', opts: [], fields: ['page'], defaults: { page: 'g' },
  async build(g, st) {
    const tabs = [['g', 'Général'], ['r', 'Classements'], ['s', 'Salons'], ['c', 'Croissance']];
    const row = buttons(tabs.map(([v, l]) => btn(id('serveur', st, `b.page.${v}`), l, { on: st.page === v })));
    if (st.page !== 'c') return ui.picture(await render.guild(g, st.page), [row]);
    const gid = g.id, w = [0, 1, 2, 3].map(k => t.joins(gid, 7, k * 7)), j30 = t.joins(gid, 30);
    const s = t.series(gid, 30), busiest = s.reduce((a, d) => (d[1] > a[1] ? d : a), s[0]);
    return screen({
      title: g.name, sub: 'Croissance et pics', thumb: g.iconURL({ size: 128 }),
      blocks: [
        `Membres : **${nf(g.memberCount)}**\nArrivées sur 30 jours : **${nf(j30[0])}**\nDéparts sur 30 jours : **${nf(j30[1])}**\nSolde : **${j30[0] - j30[1] >= 0 ? '+' : ''}${nf(j30[0] - j30[1])}**`,
        `### Semaine par semaine\n${w.map(([a, l], k) => `${k ? `Il y a ${k} semaine${k > 1 ? 's' : ''}` : 'Cette semaine'} : ${nf(a)} arrivées, ${nf(l)} départs`).join('\n')}`,
        `### Pics d’activité sur 14 jours\n${peaks(t.hoursOf(gid, 14), v => plural(v, 'message'))}\nJour le plus actif sur 30 jours : ${busiest?.[1] ? `**${ui.dayLabel(busiest[0])}** (${plural(busiest[1], 'message')})` : '*aucun*'}`,
      ],
      foot: 'Les arrivées et départs sont comptés depuis l’installation du bot.',
      rows: [row],
    });
  },
});
def('members', {
  cat: 'server', alias: ['membres', 'mb'], desc: 'Évolution des membres en image : total, arrivées et départs jour par jour',
  usage: '[période]', opts: [{ ...PERIOD_SHORT, choices: PERIOD_SHORT.choices.filter(([v]) => v !== '1') }], fields: ['p'], defaults: { p: '14' },
  async build(g, st) {
    return ui.picture(await render.members(g, P(st.p)), [periodSelect(id('members', st, 's.p'), st.p, ['7', '14', '30', '90'])]);
  },
});
def('channel', {
  cat: 'server', alias: ['c', 'salon'], desc: 'Statistiques d’un salon : messages ou temps vocal, membres actifs, top, pics d’activité',
  usage: '[salon] [période]', opts: [{ f: 'c', name: 'salon', type: 'channel', desc: 'Le salon (celui-ci par défaut)' }, PERIOD_SHORT], fields: ['c', 'p'], defaults: { p: '14' },
  async build(g, st) {
    const ch = g.channels.cache.get(st.c);
    const voice = ch ? ch.isVoiceBased() : false, i = voice ? 1 : 0, n = P(st.p);
    const people = t.channelUsers(g.id, st.c, n), total = Object.values(people).reduce((s, a) => s + a[i], 0);
    const top = sorted(people, i).slice(0, 5).map(([u, a]) => `${at(u)} : ${val(i, a[i])}`);
    const prev = Object.values(t.channelUsers(g.id, st.c, n, n)).reduce((s, a) => s + a[i], 0);
    return screen({
      title: ch ? `${voice ? '' : '#'}${ch.name}` : 'Salon supprimé', sub: `${voice ? 'Salon vocal' : 'Salon écrit'}, ${PL(st.p)}`,
      blocks: [
        `${voice ? 'Temps vocal' : 'Messages'} : **${val(i, total)}** (${pct(total, prev)} par rapport à la période d’avant)\nMembres actifs : **${nf(Object.values(people).filter(a => a[i] > 0).length)}**\nMoyenne par jour : **${voice ? dur(total / n) : nf(total / n)}**`,
        `### Top\n${ui.list(top)}`,
        `### Pics d’activité\n${peaks(t.hoursOf(g.id, n, { cid: st.c, voice }), v => (voice ? `${nf(v)} min` : plural(v, 'message')))}`,
      ],
      rows: [periodSelect(id('channel', st, 's.p'), st.p, ['1', '7', '14', '30', '90'])],
    });
  },
});
def('topchannels', {
  cat: 'server', alias: ['tc'], desc: 'Salons les plus actifs : messages ou vocal, participants, moyennes, évolution des places',
  usage: '[messages|vocal] [période]', opts: [{ f: 'k', name: 'type', type: 'choice', desc: 'Messages ou vocal', choices: [['m', 'Messages'], ['v', 'Vocal']], words: { messages: 'm', vocal: 'v' } }, PERIOD_SHORT],
  fields: ['k', 'p'], defaults: { k: 'm', p: '14' },
  async build(g, st) {
    const i = st.k === 'v' ? 1 : 0, n = P(st.p), all = t.channels(g.id, n), prev = t.channels(g.id, n, n), ppl = t.channelPeople(g.id, n);
    const lines = sorted(all, i).slice(0, 10).map(([c, a], k) => {
      const p = ppl[c]?.size || 0;
      return `<#${c}> : **${val(i, a[i])}**, ${plural(p, 'participant')}, ${i ? dur(a[i] / (p || 1)) : nf(a[i] / (p || 1))} par participant  (${move(k + 1, rankOf(prev, c, i))})`;
    });
    return screen({
      title: `Salons les plus actifs`, sub: `${i ? 'Vocal' : 'Messages'}, ${PL(st.p)}`,
      blocks: [ui.list(lines)],
      foot: 'Entre parenthèses : places gagnées ou perdues par rapport à la période d’avant.',
      rows: [buttons([btn(id('topchannels', st, 'b.k.m'), 'Messages', { on: !i }), btn(id('topchannels', st, 'b.k.v'), 'Vocal', { on: !!i })]), periodSelect(id('topchannels', st, 's.p'), st.p, ['1', '7', '14', '30', '90'])],
    });
  },
});
def('toproles', {
  cat: 'server', alias: ['tr'], desc: 'Activité par rôle : messages, vocal, membres actifs, moyenne par membre, évolution',
  usage: '[messages|vocal] [période]', opts: [{ f: 'k', name: 'type', type: 'choice', desc: 'Messages ou vocal', choices: [['m', 'Messages'], ['v', 'Vocal']], words: { messages: 'm', vocal: 'v' } }, PERIOD_SHORT],
  fields: ['k', 'p'], defaults: { k: 'm', p: '14' },
  async build(g, st) {
    const i = st.k === 'v' ? 1 : 0, n = P(st.p), now = t.users(g.id, n), before = t.users(g.id, n, n);
    const calc = all => {
      const out = {};
      for (const role of g.roles.cache.values()) {
        if (role.id === g.id || role.managed || !role.members.size) continue;
        let v = 0, act = 0; for (const id of role.members.keys()) { const x = all[id]?.[i] || 0; v += x; if (x) act++; }
        if (v) out[role.id] = [v, act, role.members.size];
      }
      return out;
    };
    const A = calc(now), B = calc(before), prevRank = Object.entries(B).sort((a, b) => b[1][0] - a[1][0]).map(([r]) => r);
    const lines = Object.entries(A).sort((a, b) => b[1][0] - a[1][0]).slice(0, 10).map(([r, [v, act, size]], k) => {
      const was = prevRank.indexOf(r);
      return `<@&${r}> : **${val(i, v)}**, ${nf(act)} actifs sur ${nf(size)}, ${i ? dur(v / size) : nf(v / size)} par membre  (${was < 0 ? 'nouveau' : move(k + 1, was + 1)})`;
    });
    return screen({
      title: 'Activité par rôle', sub: `${i ? 'Vocal' : 'Messages'}, ${PL(st.p)}`,
      blocks: [ui.list(lines)],
      foot: 'Calculé avec les rôles actuels des membres.',
      rows: [buttons([btn(id('toproles', st, 'b.k.m'), 'Messages', { on: !i }), btn(id('toproles', st, 'b.k.v'), 'Vocal', { on: !!i })]), periodSelect(id('toproles', st, 's.p'), st.p, ['1', '7', '14', '30', '90'])],
    });
  },
});
def('inactifs', {
  cat: 'server', alias: ['inactif', 'inactive'], desc: 'Membres sans message ni vocal depuis une semaine ou plus, du plus ancien au plus récent',
  usage: '[période]', opts: [{ ...PERIOD_SHORT, choices: PERIOD_SHORT.choices.filter(([v]) => v !== '1') }], fields: ['p', 'pg'], defaults: { p: '30', pg: '0' },
  async build(g, st) {
    const n = P(st.p), active = t.users(g.id, n), { last, since } = t.lastSeen(g.id);
    if (g.members.cache.size < g.memberCount) await g.members.fetch().catch(() => null);
    const limit = Date.now() - n * 86400000;
    // Une personne arrivée pendant la période n'a pas encore eu le temps d'être inactive.
    const people = g.members.cache.filter(m => !m.user.bot && (m.joinedTimestamp || 0) < limit);
    const rows = [...people.values()].filter(m => !active[m.id]).map(m => [m, last.get(m.id) || ''])
      .sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : (a[0].joinedTimestamp || 0) - (b[0].joinedTimestamp || 0)));
    const pages = Math.max(1, Math.ceil(rows.length / 15)), pg = Math.min(Math.max(0, Number(st.pg) || 0), pages - 1);
    st.pg = String(pg);
    const lines = rows.slice(pg * 15, pg * 15 + 15).map(([m, k]) => `${at(m.id)} : ${k ? `vu ${ui.dayLabel(k)}` : 'aucune activité connue'}`);
    const young = since && Date.parse(since) > limit;
    return screen({
      title: 'Membres inactifs', sub: `${g.name}, ${PL(st.p)}`,
      blocks: [
        `**${nf(rows.length)}** sur ${plural(people.size, 'membre présent', 'membres présents')} depuis le début de la période${people.size ? ` (${Math.round((rows.length / people.size) * 100)} %)` : ''}`,
        lines.join('\n') || 'Personne : tout le monde a parlé ou est venu en vocal.',
      ],
      foot: `Page ${pg + 1} sur ${pages}. ${young || !since ? `Attention, je compte l’activité seulement depuis ${since ? `le ${ui.date(Date.parse(since))}` : 'aujourd’hui'} : des membres actifs avant peuvent être dans la liste.` : 'Les membres arrivés pendant la période ne sont pas comptés.'}`,
      rows: [
        periodSelect(id('inactifs', { ...st, pg: '0' }, 's.p'), st.p, ['7', '14', '30', '90']),
        buttons([btn(id('inactifs', st, `b.pg.${pg - 1}`), 'Précédent', { off: pg === 0 }), btn(id('inactifs', st, `b.pg.${pg + 1}`), 'Suivant', { off: pg >= pages - 1 })]),
      ],
    });
  },
});
// Le fond des images de ce serveur. `staff` : réservé (voir run.js). `before` fait le changement, puis l'écran montre le résultat.
const NAMED = { origine: 'Celui d’origine', banniere: 'Bannière du serveur', image: 'Image envoyée' };
const COLOR_NAMES = { noir: 'Noir', gris: 'Gris', bleu: 'Bleu', nuit: 'Bleu nuit', violet: 'Violet', rose: 'Rose', rouge: 'Rouge', bordeaux: 'Bordeaux', orange: 'Orange', marron: 'Marron', vert: 'Vert', turquoise: 'Turquoise', blanc: 'Blanc' };
const OPACITIES = ['20', '40', '60', '70', '80', '100'];
def('fond', {
  cat: 'server', alias: ['background', 'bg'], staff: true, desc: 'Changer le fond des images : une image, la bannière du serveur ou une couleur',
  usage: '[image, couleur, bannière ou reset]',
  opts: [
    { f: 'i', name: 'image', type: 'image', desc: 'L’image à mettre en fond (PNG, JPG, WEBP ou GIF)' },
    { f: 'x', name: 'choix', type: 'string', desc: 'Une couleur (#1e1e2e, violet...), « bannière » ou « reset »' },
    { f: 'o', name: 'opacite', type: 'choice', desc: 'Force de l’image, en pourcentage', choices: OPACITIES.map(v => [v, `${v} %`]), words: Object.fromEntries(OPACITIES.map(v => [`${v}%`, v])) },
  ],
  fields: [],
  // `source` : l'image reçue avec la commande, s'il y en a une. Renvoie une phrase si le changement n'est pas possible.
  async before(g, st, source) {
    const x = String(st.x || '').trim(), word = x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (st.o) { if (!OPACITIES.includes(st.o)) return 'Choisis une opacité de la liste.'; fond.set(g.id, { opacity: Number(st.o) }); }
    if (source) return fond.saveImage(g.id, source);
    if (!x) return null;
    if (/^(reset|origine|defaut|off|aucun|retirer|enlever|supprimer)$/.test(word)) { fond.set(g.id, { kind: 'origine', opacity: fond.OPACITY }); return null; }
    if (/^banni?ere$/.test(word)) {
      if (!(await fond.bannerOf(g)).img) return 'Ce serveur n’a pas de bannière. Envoie plutôt une image avec la commande.';
      fond.set(g.id, { kind: 'banniere' }); return null;
    }
    if (word === 'image') { if (!fond.hasImage(g.id)) return 'Aucune image gardée. Envoie-en une avec la commande.'; fond.set(g.id, { kind: 'image' }); return null; }
    const color = fond.color(word);
    if (color) { fond.set(g.id, { kind: 'couleur', color }); return null; }
    if (/^<?https?:/i.test(x)) return fond.saveImage(g.id, { url: x.replace(/^<|>$/g, '') });
    return 'Je n’ai pas compris. Envoie une image avec la commande, ou écris une couleur (`violet`, `#1e1e2e`), `bannière` ou `reset`.';
  },
  async build(g, st, prefix = 'S?') {
    const f = fond.get(g.id), named = Object.keys(COLOR_NAMES).find(k => fond.COLORS[k] === f.color), pic = f.kind === 'image' || f.kind === 'banniere';
    const now = f.kind === 'couleur' ? `Couleur ${named ? COLOR_NAMES[named].toLowerCase() : `\`${f.color}\``}` : NAMED[f.kind];
    const who = await member(g, st.by);
    return screen({
      title: 'Fond des images', sub: `**${now}**${pic ? `, opacité ${f.opacity} %` : ''}. Il sert pour toutes les images de ce serveur.`,
      image: who ? await render.user(who) : await render.guild(g),
      blocks: [`Envoie \`${prefix}fond\` avec une image en pièce jointe, ou en réponse à une image.\nSinon : \`${prefix}fond #1e1e2e\`, \`${prefix}fond bannière\`, \`${prefix}fond reset\`.`],
      rows: [
        select(id('fond', st, 's.x'), 'Choisir le fond', [
          ['origine', NAMED.origine, 'Sombre pour S?u, violet avec la bannière pour le serveur'.replace('S?', prefix)],
          ['banniere', NAMED.banniere, 'Suit la bannière si elle change'],
          ...(fond.hasImage(g.id) ? [['image', NAMED.image, 'La dernière image envoyée']] : []),
          ...Object.entries(COLOR_NAMES).map(([k, n]) => [k, n]),
        ], f.kind === 'couleur' ? named : f.kind),
        pic ? select(id('fond', st, 's.o'), 'Opacité de l’image', OPACITIES.map(v => [v, `Opacité ${v} %`]), f.opacity) : null,
      ],
    });
  },
});
def('lives', {
  cat: 'server', alias: ['live', 'direct'], desc: 'Activité en direct : membres en vocal, salons occupés, messages par minute, état de la collecte',
  usage: '', opts: [], fields: ['r'],
  async build(g, st) {
    const by = new Map();
    let people = 0, stream = 0;
    for (const vs of g.voiceStates.cache.values()) {
      if (!vs.channelId || vs.member?.user?.bot) continue;
      people++; if (vs.streaming) stream++;
      const o = by.get(vs.channelId) || by.set(vs.channelId, [0, 0]).get(vs.channelId); o[0]++; if (vs.streaming) o[1]++;
    }
    const chans = [...by.entries()].sort((a, b) => b[1][0] - a[1][0]).slice(0, 10).map(([c, [n, s]]) => `<#${c}> : ${plural(n, 'membre')}${s ? `, ${s} en stream` : ''}`);
    const s = t.state(g.id);
    return screen({
      title: 'En direct', sub: g.name, thumb: g.iconURL({ size: 128 }),
      blocks: [
        `**Membres en vocal :** ${nf(people)}\n**En stream :** ${nf(stream)}\n**Salons occupés :** ${nf(by.size)}\n**Messages par minute :** ${t.perMinute(g.id).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}\n-# Moyenne des 5 dernières minutes.`,
        `### Salons occupés\n${chans.join('\n') || 'Personne en vocal pour le moment.'}`,
        `### Collecte\n**Suivi depuis le :** ${s.since ? ui.dayLabel(s.since) : 'aujourd’hui'}, ${plural(s.days, 'jour')} gardés\n**Membres suivis :** ${nf(s.members)}\n**Sessions vocales ouvertes :** ${nf(s.open)}\n**Dernière sauvegarde :** ${s.savedAt ? ui.time(s.savedAt) : '*pas encore*'}`,
      ],
      foot: `Mis à jour le ${ui.time(Date.now())}`,
      rows: [buttons([btn(id('lives', st, 'go'), 'Actualiser')])],
    });
  },
});

// ----- Aide -----
const CATS = [
  ['stats', 'Statistiques', 'Messages, vocal, records et progression de chaque membre.'],
  ['social', 'Social', 'Comparaisons, flammes, duos et cercles d’échanges entre membres.'],
  ['top', 'Classements', 'Les membres et duos les plus actifs : top en image et classement complet.'],
  ['server', 'Serveur', 'Vue d’ensemble du serveur, de ses salons, de ses rôles et de l’activité en direct.'],
  ['help', 'Aide', 'Retrouver les commandes et leur utilisation.'],
];
def('help', {
  cat: 'help', alias: ['aide', 'h'], desc: 'Toutes les commandes, par catégorie, avec la fiche de chacune',
  usage: '[commande]', opts: [{ f: 'x', name: 'commande', type: 'string', desc: 'Une commande pour ouvrir sa fiche' }], fields: ['v', 'x', 'pg'], defaults: { v: 'home', x: '', pg: '0' },
  async build(g, st, prefix = 'S?') {
    if (st.v === 'home' && st.x) { const c = find(st.x); st.v = c ? 'cmd' : 'home'; st.x = c?.name || ''; }
    const nav = extra => buttons([btn(id('help', { ...st, v: 'home', x: '', pg: '0' }, 'home'), 'Accueil', { on: st.v === 'home' }), ...extra]);
    if (st.v === 'cmd') {
      const c = C[st.x] || C.help;
      return screen({
        title: `/${c.name}`, sub: c.desc,
        blocks: [
          `**Commande préfixe** : ${[...new Set([c.name, ...c.alias])].map(a => `\`${prefix}${a}\``).join(', ')}\n**Utilisation** : \`${prefix}${c.alias[0] || c.name}${c.usage ? ` ${c.usage}` : ''}\``,
          c.opts.length ? `### Options\n${c.opts.map(o => `**${o.name}** : ${o.desc}${o.choices ? ` (${o.choices.map(x => x[1]).join(', ')})` : ''}`).join('\n')}` : null,
          `**Thème :** ${CATS.find(([k]) => k === c.cat)?.[1]}`,
        ],
        rows: [nav([btn(id('help', { ...st, v: 'cat', x: c.cat, pg: '0' }, 'back'), 'Retour')])],
      });
    }
    if (st.v === 'cat') {
      const ci = Math.max(0, CATS.findIndex(([k]) => k === st.x)), [key, label, about] = CATS[ci];
      const all = Object.values(C).filter(c => c.cat === key), pages = Math.ceil(all.length / 10), pg = Math.min(Number(st.pg) || 0, pages - 1);
      const shown = all.slice(pg * 10, pg * 10 + 10);
      return screen({
        title: label, sub: `${plural(all.length, 'commande')}${pages > 1 ? `, page ${pg + 1} sur ${pages}` : ''}. ${about}`,
        blocks: [shown.map(c => `\`${prefix}${c.alias[0] || c.name}${c.usage ? ` ${c.usage}` : ''}\` ${c.desc}`).join('\n')],
        rows: [
          select(id('help', st, 's.cat'), 'Changer de thème', CATS.map(([k, l, d]) => [k, l, d]), key),
          key !== 'help' ? select(id('help', st, 's.try'), 'Essayer une commande', all.filter(c => !c.two).map(c => [c.name, `/${c.name}`, c.desc])) : null,
          select(id('help', st, 's.cmd'), 'Ouvrir la fiche d’une commande', all.map(c => [c.name, `/${c.name}`, c.desc])),
          nav(pages > 1 ? [
            btn(id('help', { ...st, pg: String(pg - 1) }, 'prev'), 'Précédent', { off: pg === 0 }),
            btn(id('help', { ...st, pg: String(pg + 1) }, 'next'), 'Suivant', { off: pg >= pages - 1 }),
          ] : []),
        ],
      });
    }
    return screen({
      title: 'Commandes', sub: `Préfixe \`${prefix}\`, ou les commandes slash. Choisis un thème.`,
      blocks: CATS.map(([k, l, d]) => `**${l}**, ${plural(Object.values(C).filter(c => c.cat === k).length, 'commande')}\n${d}`),
      rows: [select(id('help', st, 's.cat'), 'Choisis un thème', CATS.map(([k, l, d]) => [k, l, d]))],
    });
  },
});

// ---------- Identifiants des boutons ----------
function id(cmd, st, act) { return ['sx', cmd, st.by || '', ...C[cmd].fields.map(f => st[f] ?? ''), act].join(':').slice(0, 100); }
function decode(customId) {
  const parts = customId.split(':');
  const c = C[parts[1]]; if (!c) return null;
  const st = { by: parts[2] };
  c.fields.forEach((f, k) => { st[f] = parts[3 + k]; });
  return { c, st, act: parts.slice(3 + c.fields.length).join(':') };
}
const find = name => { const n = String(name || '').toLowerCase().replace(/^\//, ''); return Object.values(C).find(c => c.name === n) || Object.values(C).find(c => c.alias.includes(n)) || null; };
const ALIASES = Object.fromEntries(Object.values(C).flatMap(c => [[c.name, c.name], ...c.alias.map(a => [a, c.name])]));

// ---------- État de départ depuis une commande slash ou préfixe ----------
function fill(c, st, author, channelId) {
  for (const [k, v] of Object.entries(c.defaults || {})) if (st[k] === undefined || st[k] === null || st[k] === '') st[k] = v;
  if (c.fields.includes('m') && !st.m) st.m = author;
  if (c.fields.includes('c') && !st.c) st.c = channelId;
  if (c.two) { if (!st.a) return 'Donne au moins un membre.'; if (!st.b) st.b = author; if (st.a === st.b) return 'Choisis deux membres différents.'; }
  return null;
}
function fromSlash(c, i) {
  const st = { by: i.user.id };
  for (const o of c.opts) {
    if (o.type === 'user') st[o.f] = i.options.getUser(o.name)?.id;
    else if (o.type === 'channel') st[o.f] = i.options.getChannel(o.name)?.id;
    else if (o.type === 'image') continue; // lue dans run.js
    else st[o.f] = i.options.getString(o.name) || undefined;
  }
  return st;
}
function fromWords(c, words, authorId) {
  const st = { by: authorId };
  const users = c.opts.filter(o => o.type === 'user'), chans = c.opts.filter(o => o.type === 'channel'), choices = c.opts.filter(o => o.type === 'choice');
  const rest = [];
  for (const w of words) {
    const u = w.match(/^<@!?(\d{17,20})>$/) || (users.length && w.match(/^(\d{17,20})$/));
    const ch = w.match(/^<#(\d{17,20})>$/) || (chans.length && !users.length && w.match(/^(\d{17,20})$/));
    if (ch && chans.length) { st[chans.shift().f] = ch[1]; continue; }
    if (u && users.length) { st[users.shift().f] = u[1]; continue; }
    const lw = w.toLowerCase().replace(/j(ours?)?$/, '');
    const o = choices.find(x => x.choices.some(([v]) => v === lw) || x.words?.[w.toLowerCase()]);
    if (o) { st[o.f] = o.words?.[w.toLowerCase()] || lw; choices.splice(choices.indexOf(o), 1); continue; }
    rest.push(w);
  }
  if (c.opts.some(o => o.type === 'string') && rest.length) st[c.opts.find(o => o.type === 'string').f] = rest.join(' ');
  return st;
}
function slashData(c) {
  const b = new SlashCommandBuilder().setName(c.name).setDescription(c.desc.slice(0, 100));
  for (const o of c.opts) {
    if (o.type === 'user') b.addUserOption(x => x.setName(o.name).setDescription(o.desc));
    else if (o.type === 'channel') b.addChannelOption(x => x.setName(o.name).setDescription(o.desc).addChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildStageVoice));
    else if (o.type === 'image') b.addAttachmentOption(x => x.setName(o.name).setDescription(o.desc));
    else if (o.type === 'choice') b.addStringOption(x => x.setName(o.name).setDescription(o.desc).addChoices(...o.choices.map(([value, name]) => ({ name, value }))));
    else b.addStringOption(x => x.setName(o.name).setDescription(o.desc));
  }
  return b;
}

module.exports = { C, CATS, id, decode, find, ALIASES, fill, fromSlash, fromWords, slashData };
