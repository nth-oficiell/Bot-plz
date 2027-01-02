// Les points de chaque serveur : total, semaine et mois (heure de Paris), parties gagnées, meilleur temps, paliers.
const store = require('./store').open('points.json', () => ({ m: {}, sem: null, paliers: [], top: null, annonce: null }));

const PARIS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
function paris(now) {
  const p = Object.fromEntries(PARIS.formatToParts(new Date(now)).map(x => [x.type, x.value]));
  const day = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)), monday = day - ((new Date(day).getUTCDay() + 6) % 7) * 86400000;
  return { hour: Number(p.hour), month: `${p.year}-${p.month}`, week: new Date(monday).toISOString().slice(0, 10) };
}
const get = gid => store.get(gid);
const ranked = (g, value) => Object.entries(g.m).map(([id, e]) => [id, value(e)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);

// La semaine a changé : le podium de la précédente est mis de côté pour être annoncé, et `reset` remet les totaux à zéro.
function turn(gid, now, reset) {
  const g = get(gid), { week } = paris(now);
  if (g.sem === week) return;
  if (g.sem) {
    const podium = ranked(g, e => (e.sk === g.sem ? e.s : 0)).slice(0, 3);
    if (podium.length) g.annonce = { sem: g.sem, podium };
    if (reset) for (const e of Object.values(g.m)) e.t = 0;
  }
  g.sem = week;
  store.save();
}
const of = (gid, uid) => get(gid).m[uid] || { t: 0, w: 0, best: null };
const value = (period, now) => {
  const { week, month } = paris(now);
  return period === 'semaine' ? e => (e.sk === week ? e.s : 0) : period === 'mois' ? e => (e.mk === month ? e.mo : 0) : e => e.t;
};
const board = (gid, period, now) => ranked(get(gid), value(period, now));
function rank(gid, uid, period, now) {
  const n = board(gid, period, now).findIndex(x => x[0] === uid);
  return n < 0 ? null : n + 1;
}
// Ajoute (ou retire, n négatif) des points. `win` : { time } pour une partie gagnée.
function add(gid, uid, n, now, { win, reset } = {}) {
  turn(gid, now, reset);
  const g = get(gid), { week, month } = paris(now);
  const e = (g.m[uid] ||= { t: 0, s: 0, sk: week, mo: 0, mk: month, w: 0, best: null });
  if (e.sk !== week) { e.sk = week; e.s = 0; }
  if (e.mk !== month) { e.mk = month; e.mo = 0; }
  for (const k of ['t', 's', 'mo']) e[k] = Math.max(0, e[k] + n);
  if (win) { e.w++; e.best = e.best == null ? win.time : Math.min(e.best, win.time); }
  store.save();
  return e;
}
function clear(gid) { const g = get(gid); g.m = {}; g.annonce = null; store.save(); }

module.exports = { get, of, add, turn, board, rank, clear, paris, save: store.save };
