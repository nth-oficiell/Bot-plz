// La carte d'un membre (S?u, /stats) : sombre et sobre, bleu pour les messages, vert pour le vocal.
// Quatre pages au même dessin : général, messages, vocal, classements. Tout porte sur les 14 derniers jours.
const t = require('./tracker');
const { toile, hasNoto, measure } = require('./toile');
const { picture, known } = require('./photos');
const { dur } = require('./ui');
const fond = require('./fond');

const W = 1200, H = 636, DAYS = 14, L = 48, R = 1152;
const C = { back: '#181818', card: '#1e1e1e', line: '#262626', dash: '#2c2c2c', ring: '#363636', text: '#ededed', soft: '#c4c4c4', muted: '#9c9c9c', gold: '#cda566' };
const KINDS = [
  { i: 0, title: 'MESSAGES', color: '#5b97bd', bar: '#3c5b6e', pill: '#262f34', unit: 'messages' },
  { i: 1, title: 'VOCAL', color: '#7fb295', bar: '#4e685a', pill: '#2b332e', unit: 'en vocal' },
];

// Les caractères que la police ne connaît pas sont retirés ; les séparateurs fréquents dans les salons sont remplacés.
const SAME = { '・': ' · ', '･': ' · ', '•': ' · ', '●': ' · ', '│': ' | ', '┃': ' | ', '┇': ' | ', '︱': ' | ', '︲': ' | ', '╎': ' | ' };
const clean = (...names) => {
  for (const s of names) {
    const out = [...String(s || '').normalize('NFKC')].filter(ch => SAME[ch] || hasNoto(ch)).map(ch => SAME[ch] || ch).join('').replace(/\s+/g, ' ').replace(/^[ ·|]+|[ ·|]+$/g, '');
    if (out) return out;
  }
  return null;
};
const nf = n => Math.round(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const date = ts => new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' });
const short = k => `${k.slice(8, 10)}/${k.slice(5, 7)}`;
const show = (kind, v) => (kind.i ? dur(v) : nf(v));
const text = (c, s, x, y, size, color = C.text, opts = {}) => c.text(s, x, y, size, color, { w: 'n5', ...opts });
const bold = (c, s, x, y, size, color = C.text, opts = {}) => c.text(s, x, y, size, color, { w: 'n7', ...opts });
const label = (c, s, x, y, size = 14, color = C.muted, opts = {}) => bold(c, s, x, y, size, color, { gap: 0.8, ...opts });

const top = (all, i, n = Infinity) => Object.entries(all).filter(([, a]) => a[i] > 0).sort((a, b) => b[1][i] - a[1][i]).slice(0, n);
const rank = (all, id, of) => { const mine = all[id] ? of(all[id]) : 0; return mine > 0 ? 1 + Object.values(all).filter(a => of(a) > mine).length : null; };
// Rang du serveur : un message compte autant qu'une minute de vocal.
const points = a => (a[0] || 0) + (a[1] || 0) / 60;

function frame(c, x, y, w, h) {
  if (c.own) return c.box(x, y, w, h, C.card, 18, fond.SEEN);
  c.box(x, y, w, h, C.line, 18);
  c.box(x + 1.5, y + 1.5, w - 3, h - 3, C.card, 16.5);
}
function pill(c, right, y, s, kind) {
  const w = measure(s, 16, 'n7') + 24;
  c.box(right - w, y, w, 30, kind.pill, 15);
  bold(c, s, right - w / 2, y + 21, 16, kind.color, { align: 'center' });
}
// Icônes dessinées : une bulle pour les messages, un haut-parleur pour le vocal. (x, y) est le centre.
const arc = (cx, cy, r, from, to, n = 10) => Array.from({ length: n + 1 }, (_, k) => { const a = ((from + ((to - from) * k) / n) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
function bubble(c, x, y, color) {
  c.line([...arc(x - 6, y - 5, 3, 180, 270, 4), ...arc(x + 6, y - 5, 3, 270, 360, 4), ...arc(x + 6, y + 2, 3, 0, 90, 4), [x - 1, y + 5], [x - 5.5, y + 9], [x - 5.5, y + 5], ...arc(x - 6, y + 2, 3, 90, 180, 4), [x - 9, y - 5]], color, 2);
}
function speaker(c, x, y, color, k = 1) {
  c.box(x - 9 * k, y - 3 * k, 5 * k, 6 * k, color, 1);
  c.poly([[x - 6 * k, y - 3 * k], [x, y - 7.5 * k], [x, y + 7.5 * k], [x - 6 * k, y + 3 * k]], color);
  c.line(arc(x + 0.5 * k, y, 4 * k, -50, 50), color, 1.8 * k);
  c.line(arc(x + 0.5 * k, y, 8 * k, -52, 52), color, 1.8 * k);
}
function heading(c, x, y, kind) {
  c.box(x, y, 34, 34, kind.pill, 9);
  (kind.i ? speaker : bubble)(c, x + 17, y + 17, kind.color);
  label(c, kind.title, x + 48, y + 23, 16, C.soft);
}
// Une barre par jour ; un petit tiret pour les jours sans rien.
function bars(c, x, w, floor, h, vals, kind, width) {
  const max = Math.max(...vals), slot = w / vals.length;
  vals.forEach((v, k) => {
    const bx = x + slot * k + (slot - width) / 2, bh = v ? Math.max(6, (h * v) / max) : 4;
    c.box(bx, floor - bh, width, bh, v ? kind.bar : C.dash, v ? 4 : 2);
  });
}
// « Aujourd'hui 0 · 7 j 2 »
function recap(c, x, y, pairs) {
  pairs.forEach(([name, value], k) => {
    if (k) { c.disc(x + 14, y - 6, 2.5, C.ring); x += 28; }
    x += text(c, name, x, y, 18, C.muted) + 8;
    x += bold(c, value, x, y, 18);
  });
}
// Le haut de chaque page : la photo, le nom, et un rang à droite.
async function header(c, member, title, place, count) {
  const img = await picture(member.displayAvatarURL({ extension: 'png', size: 256, forceStatic: true }), 6000, C.card);
  // Sur un fond choisi avec S?fond, le haut a son cadre comme le reste : le nom se lit sur n'importe quelle image.
  const o = c.own ? 28 : 0, X = 100 + o, N = 178 + o, E = R - o;
  if (c.own) frame(c, L, 30, 1104, 140);
  c.disc(X, 100, 55, C.ring);
  c.disc(X, 100, 52, C.card, img);
  const user = clean(member.user.username) || 'membre', name = clean(member.displayName) || user;
  if (!img) bold(c, [...name][0].toUpperCase(), X, 117, 46, C.muted, { align: 'center' });
  label(c, title, E, 68, 14, C.muted, { align: 'right' });
  const n = place ? nf(place) : '-', size = 56, wide = bold(c, n, E, 125, size, place ? C.text : C.muted, { align: 'right' });
  if (place) bold(c, '#', E - wide - 3, 125, 34, C.gold, { align: 'right' });
  const under = text(c, `sur ${nf(count)} actif${count > 1 ? 's' : ''}`, E, 154, 20, C.muted, { align: 'right' });
  const max = E - Math.max(wide + 40, under, measure(title, 14, 'n7', 0.8)) - 40 - N;
  bold(c, name, N, 100, 44, C.text, { max });
  text(c, `@${user}${member.joinedTimestamp ? ` · Membre depuis le ${date(member.joinedTimestamp)}` : ''}`, N, 138, 22, C.muted, { max });
}
function sign(c) {
  if (c.own) { const w = measure('Stats by Glow Bots', 14.5, 'n5') + 24; c.box(R - w, 597, w, 24, C.card, 12); }
  text(c, 'Stats by Glow Bots', c.own ? R - 12 : R, c.own ? 614 : 612, 14.5, C.muted, { align: 'right' });
}
// Le bandeau du bas : trois colonnes séparées par un trait fin. Chaque colonne dessine sa valeur.
function strip(c, columns) {
  frame(c, L, 488, 1104, 103);
  columns.forEach(([title, draw], k) => {
    const x = 76 + k * 368;
    if (k) c.box(x - 28, 512, 1, 56, C.line);
    label(c, title, x, 528);
    draw(x);
  });
}
const nothing = (c, x, y = 566) => text(c, 'Aucun pour l’instant', x, y, 20, C.muted);
// Un salon et ce qui y a été fait : « # chat 9 msg ».
function channel(c, g, x, kind, best, y = 566, size = 24, room = 312) {
  const small = Math.round(size * 0.75), value = kind.i ? dur(best[1][1]) : `${nf(best[1][0])} msg`, from = x;
  if (kind.i) { speaker(c, x + 9, y - size * 0.34, kind.color, 0.9); x += 30; } else x += text(c, '#', x, y, size * 1.15, kind.color) + 14;
  const name = clean(g.channels.cache.get(best[0])?.name) || (g.channels.cache.has(best[0]) ? 'salon' : 'salon supprimé');
  x += bold(c, name, x, y, size, C.text, { max: room - (x - from) - measure(value, small, 'n5') - 12 });
  text(c, value, x + 12, y, small, kind.color);
}

async function carte(member, page = 'g') {
  const g = member.guild, gid = g.id, uid = member.id, c = toile(W, H);
  c.own = await fond.paint(c, g, { w: W, h: H, color: C.back });
  const all = t.users(gid, DAYS), zero = [0, 0], mine = all[uid] || zero, day = t.users(gid, 1)[uid] || zero, week = t.users(gid, 7)[uid] || zero;
  const chans = t.userChannels(gid, uid, DAYS), series = t.series(gid, DAYS, uid), actives = i => Object.values(all).filter(a => (i === undefined ? points(a) : a[i]) > 0).length;
  const place = i => rank(all, uid, a => a[i] || 0);

  if (page === 'm' || page === 'v') {
    const kind = KINDS[page === 'v' ? 1 : 0], i = kind.i, vals = series.map(d => d[i + 1]);
    await header(c, member, `RANG ${kind.title}`, place(i), actives(i));
    frame(c, L, 184, 722, 284);
    heading(c, 76, 212, kind);
    const wide = text(c, `${i ? 'en vocal' : mine[0] > 1 ? 'messages' : 'message'} · 14 j`, 742, 240, 18, C.muted, { align: 'right' });
    bold(c, show(kind, mine[i]), 742 - wide - 12, 240, 34, C.text, { align: 'right' });
    bars(c, 76, 666, 424, 128, vals, kind, 30);
    const max = Math.max(...vals), slot = 666 / vals.length;
    series.forEach((d, k) => {
      const mid = 76 + slot * (k + 0.5), v = d[i + 1];
      text(c, short(d[0]), mid, 448, 13, C.muted, { align: 'center' });
      if (v) bold(c, show(kind, v), mid, 424 - Math.max(6, (128 * v) / max) - 8, 13, C.soft, { align: 'center', max: slot + 4 });
    });
    frame(c, 790, 184, 362, 284);
    label(c, 'SALONS PRÉFÉRÉS', 818, 235, 16, C.soft);
    const list = top(chans, i, 5);
    if (!list.length) nothing(c, 818, 284);
    list.forEach((best, k) => channel(c, g, 818, kind, best, 278 + k * 41, 19, 306));
    const best = series.reduce((a, d) => (d[i + 1] > a[i + 1] ? d : a));
    strip(c, [['AUJOURD’HUI', day[i]], ['7 JOURS', week[i]], ['MEILLEUR JOUR', max, best[0]]].map(([title, v, on]) => [title, x => {
      if (on && !v) return nothing(c, x);
      const w = bold(c, show(kind, v), x, 566, 24);
      return text(c, on ? `le ${short(on)}` : i ? 'en vocal' : v > 1 ? 'messages' : 'message', x + w + 12, 566, 18, kind.color);
    }]));
  } else if (page === 'r') {
    await known(g, [...new Set(KINDS.flatMap(k => top(all, k.i, 8).map(([id]) => id)))]);
    await header(c, member, 'RANG SERVEUR', rank(all, uid, points), actives());
    for (const kind of KINDS) {
      const x = L + kind.i * 562, own = place(kind.i), list = top(all, kind.i, 8).map((r, k) => [...r, k + 1]);
      // Pas dans les huit premiers : sa ligne prend la dernière place, avec son vrai rang.
      if (own && !list.some(([id]) => id === uid)) list.splice(7, 1, [uid, mine, own]);
      frame(c, x, 184, 542, 407);
      heading(c, x + 28, 204, kind);
      pill(c, x + 514, 206, '14 derniers jours', kind);
      if (!list.length) nothing(c, x + 28, 290);
      list.forEach(([id, a, n], k) => {
        const y = 252 + k * 41, me = id === uid, m = g.members.cache.get(id), u = m?.user || g.client.users.cache.get(id);
        if (me) c.box(x + 16, y, 510, 38, kind.pill, 10);
        bold(c, `${n}`, x + 46, y + 26, 18, n === 1 ? C.gold : C.muted, { align: 'center', max: 52 });
        const w = bold(c, show(kind, a[kind.i]), x + 514, y + 26, 18, me ? kind.color : C.text, { align: 'right' });
        text(c, clean(m?.displayName, u?.username) || (u ? 'Membre' : 'Ancien membre'), x + 80, y + 26, 19, me ? C.text : C.soft, { max: 414 - w });
      });
    }
  } else {
    await header(c, member, 'RANG SERVEUR', rank(all, uid, points), actives());
    for (const kind of KINDS) {
      const i = kind.i, x = L + i * 562, own = place(i);
      frame(c, x, 184, 542, 284);
      heading(c, x + 28, 212, kind);
      pill(c, x + 514, 214, own ? `#${nf(own)} du serveur` : 'Pas encore classé', kind);
      const w = bold(c, show(kind, mine[i]), x + 28, 313, 56);
      text(c, `${i ? 'en vocal' : mine[0] > 1 ? 'messages' : 'message'} · 14 j`, x + 28 + w + 16, 313, 20, C.muted);
      bars(c, x + 28, 486, 406, 66, series.map(d => d[i + 1]), kind, 22);
      recap(c, x + 28, 442, [['Aujourd’hui', show(kind, day[i])], ['7 j', show(kind, week[i])]]);
    }
    const [text1] = top(chans, 0, 1), [voice1] = top(chans, 1, 1);
    strip(c, [
      ['SALON FAVORI', x => (text1 ? channel(c, g, x, KINDS[0], text1) : nothing(c, x))],
      ['VOCAL FAVORI', x => (voice1 ? channel(c, g, x, KINDS[1], voice1) : nothing(c, x))],
      ['JOURS ACTIFS', x => bold(c, `${t.activeDays(gid, uid, DAYS)} / ${DAYS}`, x, 566, 24)],
    ]);
  }
  sign(c);
  return c.png();
}

module.exports = { carte };
