// Les stats en images (sans emoji) : carte d'un membre, carte du serveur et tops. Le dessin est dans toile.js.
const { Readable } = require('stream');
const P = require('pureimage');
const t = require('./tracker');
const { toile, has } = require('./toile');

const W = 1200, H = 680;
// Thème Aurore (le même que le panel) : fond violet très sombre, aurore violette, cyan et rose,
// la bannière du serveur derrière à 70 %, cartes violettes, touches de couleur ludiques.
const C = { panel: '#1a1830', line: '#4a4580', text: '#f5f5f7', muted: '#aaa6cc', dim: '#7d7a9c', msg: '#b3a6ff', voc: '#67e8f9', teal: '#0891b2', pink: '#db2777', violet: '#6a56e0', chip: '#242140', white: '#ffffff', shadow: '#07060f' };
const dimOf = hex => (hex === '#67e8f9' ? '#3f9fb3' : '#7d70c9'); // la même couleur, plus calme
const MEDAL = ['#c9a227', '#8f97a8', '#a8693a'];

// Les polices n'ont que l'alphabet latin : le reste (emojis, symboles) est retiré des pseudos.
const latin = s => [...String(s || '').normalize('NFKC')].filter(has).join('').replace(/\s+/g, ' ').trim();
const clean = (s, other) => latin(s) || latin(other) || 'Membre';
const nf = n => Number(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const hrs = s => (s / 3600).toLocaleString('fr-FR', { maximumFractionDigits: s >= 36000 ? 0 : s >= 3600 ? 1 : 2 }).replace(/\u202f|\u00a0/g, ' ');
const date = ts => new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' });
const stamp = () => new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à ');
const short = k => `${k.slice(8, 10)}/${k.slice(5, 7)}`;

function box(c, x, y, w, h, fill = C.panel, r = 16, shadow = false) {
  if (shadow) c.box(x + 3, y + 5, w, h, C.shadow, r);
  c.box(x, y, w, h, fill, r);
}
const text = (c, s, x, y, size, color = C.text, opts = {}) => c.text(s, x, y, size, color, opts);
// Carte sobre : titre en blanc précédé d'un petit trait de couleur (violet messages, cyan vocal).
function panel(c, x, y, w, h, title, right, color = C.line) {
  box(c, x, y, w, h, C.panel, 18, true);
  box(c, x + 22, y + 22, 4, 20, color, 2);
  text(c, title, x + 36, y + 39, 19, C.text);
  if (right) text(c, right, x + w - 22, y + 39, 14, C.muted, { w: 500, align: 'right' });
}
// Une ligne « étiquette | valeur » comme une petite pastille.
function row(c, x, y, w, label, value, unit, color = C.text) {
  box(c, x, y, w, 44, C.chip, 14);
  text(c, label, x + 16, y + 29, 17, C.muted, { w: 500 });
  const vw = text(c, value, x + 118, y + 30, 21, color);
  if (unit) text(c, unit, x + 126 + vw, y + 29, 15, C.muted, { w: 500 });
}
const banners = new Map(); // serveur -> { url, at, img } : la bannière décodée, gardée 10 minutes
const asking = new Map(); // demandes en cours : une seule à la fois par serveur ou par photo
function once(key, job) {
  if (!asking.has(key)) asking.set(key, job().finally(() => asking.delete(key)));
  return asking.get(key);
}
// Déjà vue : on la donne tout de suite, et elle est relue en arrière-plan pour la fois d'après.
async function bannerOf(guild) {
  const hit = banners.get(guild.id);
  if (hit && Date.now() - hit.at < 600000) return hit;
  const fresh = once(`g${guild.id}`, () => readBanner(guild, hit));
  if (!hit) return fresh;
  fresh.catch(() => {});
  return hit;
}
async function readBanner(guild, hit) {
  // La bannière du serveur (celle en haut de la liste des salons), relue sur Discord toutes les 10 minutes.
  const fresh = await guild.fetch().catch(() => guild);
  const url = fresh.bannerURL?.({ extension: 'png', size: 1024, forceStatic: true }) || null;
  const img = url ? (hit?.url === url && hit.img ? hit.img : await picture(url, 10000)) : null;
  const out = { url, at: Date.now(), img };
  banners.set(guild.id, out);
  return out;
}
// Le fond avec la bannière coûte cher à dessiner : il est gardé tout fait pour 12 serveurs (5 Mo chacun).
const BACKS = 12;
const backs = new Map(); // serveur -> { img, data }
const HALOS = [[150, 120, 520, [139, 124, 255], 0.45], [1060, 80, 420, [34, 211, 238], 0.22], [840, 640, 560, [236, 72, 153], 0.26]];
async function background(c, guild) {
  const b = await bannerOf(guild);
  const kept = backs.get(guild.id);
  if (kept && kept.img === b.img) { c.d.set(kept.data); backs.delete(guild.id); backs.set(guild.id, kept); return; }
  await c.backdrop('#0e0d1a', HALOS, b.img, 0.7); // l'aurore, puis la bannière du serveur à 70 %
  backs.delete(guild.id);
  if (!b.img) return; // sans bannière, le fond est le même partout et déjà gardé dans toile.js
  if (backs.size >= BACKS) backs.delete(backs.keys().next().value); // le moins utilisé s'en va
  backs.set(guild.id, { img: b.img, data: c.d.slice() });
}
// Texte lisible sur la bannière : une ombre sombre dessous.
function lifted(c, s, x, y, size, color, opts = {}) {
  text(c, s, x, y + 2, size, '#07060f', { ...opts, alpha: 0.75 });
  return text(c, s, x, y, size, color, opts);
}
function footer(c, gid, left = 'STATISTIQUES') {
  void left;
  const since = t.since(gid);
  lifted(c, `Mis à jour le ${stamp()}, heure de Paris${since ? `. Suivi depuis le ${short(since)}` : ''}`, W - 40, H - 22, 14, '#e4e0ff', { w: 500, align: 'right' });
}

const pics = new Map(); // adresse -> { at, img }, 10 minutes
async function picture(url, ms = 6000) {
  if (!url) return null;
  const hit = pics.get(url);
  // L'adresse change quand la photo change : une photo reçue reste bonne, un échec est réessayé après une minute.
  if (hit && (hit.img || Date.now() - hit.at < 60000)) return hit.img;
  return once(url, async () => {
    const img = await download(url, ms);
    if (pics.size >= 300) pics.delete(pics.keys().next().value);
    pics.set(url, { at: Date.now(), img });
    return img;
  });
}
// Membres pas encore connus du bot, demandés en une fois ; deux secondes au plus, sinon l'image part sans eux.
async function known(g, ids) {
  const user = ids.filter(id => !g.members.cache.has(id));
  if (user.length) await g.members.fetch({ user, time: 2000 }).catch(() => null);
}
async function download(url, ms) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    const img = await P.decodePNGFromStream(Readable.from([Buffer.from(await r.arrayBuffer())]));
    // Les parties transparentes prennent la couleur des cartes.
    const d = img.data, [cr, cg, cb] = [36, 33, 64];
    for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 255) { const a = d[k + 3] / 255; d[k] = cr + (d[k] - cr) * a; d[k + 1] = cg + (d[k + 1] - cg) * a; d[k + 2] = cb + (d[k + 2] - cb) * a; d[k + 3] = 255; }
    return img;
  } catch { return null; }
}
function round(c, img, cx, cy, r, ring = C.white) {
  c.disc(cx, cy, r + 3, ring);
  c.disc(cx, cy, r, C.chip, img);
}
function chip(c, x, y, w, label, value, color = C.line) {
  box(c, x, y, w, 70, C.panel, 16, true);
  box(c, x, y + 14, 4, 42, color, 2);
  text(c, label, x + w / 2, y + 27, 14, C.muted, { w: 500, align: 'center' });
  text(c, value, x + w / 2, y + 55, 21, C.text, { align: 'center', max: w - 24 });
}
// Courbes messages / vocal sur 14 jours, chacune à sa propre échelle.
function chart(c, x, y, w, h, s) {
  for (let k = 0; k <= 3; k++) c.box(x, Math.round(y + (h * k) / 3), w, 1, C.line);
  for (const [i, color] of [[1, C.msg], [2, C.voc]]) {
    const vals = s.map(d => d[i]), max = Math.max(1, ...vals);
    const pts = vals.map((v, k) => [x + (w * k) / Math.max(1, vals.length - 1), y + h - (h * v) / max]);
    c.line(pts, color, 3);
    for (const [px, py] of pts) c.disc(px, py, 5, color);
  }
  s.forEach((d, k) => { if (k % 2 === 0 || k === s.length - 1) text(c, short(d[0]), x + (w * k) / Math.max(1, s.length - 1), y + h + 22, 13, C.dim, { w: 500, align: 'center' }); });
}
function legend(c, x, y) {
  for (const [label, color] of [['Messages', C.msg], ['Vocal', C.voc]]) {
    c.disc(x, y - 5, 5, color);
    x += 12 + text(c, label, x + 10, y, 14, C.muted, { w: 500 }) + 18;
  }
}
// Barres par jour (une seule série).
function bars(c, x, y, w, h, vals, labels, color, fmt) {
  const max = Math.max(1, ...vals), gap = 10, bw = (w - gap * (vals.length - 1)) / vals.length;
  vals.forEach((v, k) => {
    const bh = Math.max(4, (h * v) / max), bx = x + k * (bw + gap);
    box(c, bx, y + h - bh, bw, bh, v ? (k === vals.length - 1 ? color : dimOf(color)) : C.chip, Math.min(8, bw / 2));
    if (v) text(c, fmt(v), bx + bw / 2, y + h - bh - 8, 13, C.muted, { w: 500, align: 'center' });
    text(c, labels[k], bx + bw / 2, y + h + 22, 13, C.dim, { w: 500, align: 'center' });
  });
}
const top = (all, i, n) => Object.entries(all).filter(([, a]) => a[i] > 0).sort((a, b) => b[1][i] - a[1][i]).slice(0, n);
const rank = (all, id, i) => (all[id]?.[i] ? 1 + Object.values(all).filter(a => a[i] > all[id][i]).length : null);
// Liste classée avec une barre de progression.
function ranking(c, x, y, w, list, i, nameOf, color, unit, mark) {
  const max = list[0]?.[1][i] || 1;
  if (!list.length) { text(c, 'Aucune donnée sur la période', x + 20, y + 40, 17, C.muted, { w: 500 }); return; }
  list.forEach(([id, a], k) => {
    const ry = y + k * 46;
    box(c, x, ry, w, 40, id === mark ? '#3d2f7a' : C.chip, 14);
    if (k < 3) c.disc(x + 26, ry + 20, 15, MEDAL[k]);
    text(c, String(k + 1), x + 26, ry + 27, 17, k < 3 ? C.white : C.muted, { align: 'center' });
    text(c, nameOf(id), x + 50, ry + 22, 16, C.text, { max: w - 220 });
    box(c, x + 50, ry + 28, Math.max(8, (w - 220) * (a[i] / max)), 6, color, 3);
    const val = i ? `${hrs(a[i])} h` : nf(a[i]);
    text(c, val, x + w - 18, ry + 27, 17, C.text, { align: 'right' });
  });
  void unit;
}
const nameIn = guild => id => { const m = guild.members.cache.get(id), u = m?.user || guild.client.users.cache.get(id); return m || u ? clean(m?.displayName, u?.username) : 'Ancien membre'; };
const chanName = guild => id => { const ch = guild.channels.cache.get(id); return ch ? clean(ch.name) : 'salon supprimé'; };

// ---------- Membre ----------
async function user(member, page = 'g') {
  const g = member.guild, gid = g.id, uid = member.id;
  const c = toile(W, H);
  await background(c, g);
  const all14 = t.users(gid, 14), d1 = t.users(gid, 1)[uid] || [0, 0], d7 = t.users(gid, 7)[uid] || [0, 0], d14 = all14[uid] || [0, 0];
  const s = t.series(gid, 14, uid), uc = t.userChannels(gid, uid, 14);
  if (page === 'r') await known(g, [...new Set([...top(all14, 0, 8), ...top(all14, 1, 8)].map(([id]) => id))]);

  round(c, await picture(member.displayAvatarURL({ extension: 'png', size: 128, forceStatic: true })), 85, 75, 42);
  lifted(c, clean(member.displayName, member.user.username), 145, 70, 36, C.white, { max: 420 });
  lifted(c, `@${clean(member.user.username)} sur ${clean(g.name)}`, 147, 100, 17, '#ebe7ff', { w: 500, max: 420 });

  if (page === 'g') {
    const st = t.streak(gid, uid);
    chip(c, 610, 40, 180, 'Compte créé', date(member.user.createdTimestamp), C.msg);
    chip(c, 800, 40, 180, 'Membre depuis', member.joinedTimestamp ? date(member.joinedTimestamp) : '-', C.voc);
    chip(c, 990, 40, 170, 'Série d’activité', `${st} jour${st > 1 ? 's' : ''}`, C.line);
    const total = `sur ${nf(g.memberCount)} membres`;
    panel(c, 40, 170, 360, 220, 'Classement', '14 derniers jours', C.line);
    for (const [k, i, label] of [[0, 0, 'Messages'], [1, 1, 'Vocal']]) {
      const ry = 228 + k * 78, r = rank(all14, uid, i);
      box(c, 60, ry, 320, 66, C.chip, 12);
      text(c, label, 80, ry + 41, 19);
      text(c, r ? `#${nf(r)}` : '-', 360, ry + 34, 26, i ? C.voc : C.msg, { align: 'right' });
      text(c, total, 360, ry + 56, 13, C.muted, { w: 500, align: 'right' });
    }
    panel(c, 420, 170, 360, 220, 'Messages', null, C.msg);
    [['Aujourd’hui', d1], ['7 jours', d7], ['14 jours', d14]].forEach(([l, a], k) => row(c, 440, 228 + k * 52, 320, l, nf(a[0]), a[0] > 1 ? 'messages' : 'message', C.msg));
    panel(c, 800, 170, 360, 220, 'Vocal', null, C.voc);
    [['Aujourd’hui', d1], ['7 jours', d7], ['14 jours', d14]].forEach(([l, a], k) => row(c, 820, 228 + k * 52, 320, l, hrs(a[1]), 'heures', C.voc));
    panel(c, 40, 410, 470, 220, 'Salons principaux', null, C.line);
    const fm = top(uc, 0, 1)[0], fv = top(uc, 1, 1)[0], cn = chanName(g);
    for (const [k, label, f, val] of [[0, 'Textuel', fm, fm && `${nf(fm[1][0])} messages`], [1, 'Vocal', fv, fv && `${hrs(fv[1][1])} h`]]) {
      const ry = 466 + k * 74;
      box(c, 60, ry, 430, 62, C.chip, 12);
      text(c, label, 80, ry + 39, 16, C.muted, { w: 500 });
      text(c, f ? `${k ? '' : '#'}${cn(f[0])}` : 'Aucune donnée', 160, ry + 39, 18, f ? C.text : C.dim, { max: 200 });
      if (f) text(c, val, 470, ry + 39, 18, k ? C.voc : C.msg, { align: 'right' });
    }
    panel(c, 530, 410, 630, 220, 'Activité quotidienne', null, C.msg);
    legend(c, 950, 444);
    chart(c, 560, 470, 570, 110, s);
  } else if (page === 'm' || page === 'v') {
    const i = page === 'm' ? 0 : 1, color = i ? C.voc : C.msg;
    chip(c, 610, 40, 180, 'Aujourd’hui', i ? `${hrs(d1[1])} h` : nf(d1[0]), C.msg);
    chip(c, 800, 40, 180, '7 jours', i ? `${hrs(d7[1])} h` : nf(d7[0]), C.voc);
    chip(c, 990, 40, 170, '14 jours', i ? `${hrs(d14[1])} h` : nf(d14[0]), C.line);
    panel(c, 40, 170, 1120, 260, i ? 'Temps vocal par jour' : 'Messages par jour', i ? 'heures' : 'messages', i ? C.voc : C.msg);
    bars(c, 70, 246, 1060, 136, s.map(d => d[i + 1]), s.map(d => short(d[0])), color, v => (i ? hrs(v) : nf(v)));
    panel(c, 40, 450, 1120, 180, i ? 'Salons vocaux les plus utilisés' : 'Salons textuels les plus utilisés', null, i ? C.voc : C.msg);
    const list = top(uc, i, 6), cn = chanName(g);
    if (!list.length) text(c, 'Aucune donnée sur la période', 60, 540, 17, C.muted, { w: 500 });
    list.forEach(([id, a], k) => {
      const cx = 60 + (k % 3) * 365, cy = 505 + Math.floor(k / 3) * 60;
      box(c, cx, cy, 350, 48, C.chip, 10);
      text(c, `${i ? '' : '#'}${cn(id)}`, cx + 16, cy + 31, 17, C.text, { max: 200 });
      text(c, i ? `${hrs(a[1])} h` : `${nf(a[0])} messages`, cx + 334, cy + 31, 17, color, { align: 'right' });
    });
  } else {
    const rm = rank(all14, uid, 0), rv = rank(all14, uid, 1);
    chip(c, 800, 40, 180, 'Rang messages', rm ? `#${nf(rm)}` : '-', C.voc);
    chip(c, 990, 40, 170, 'Rang vocal', rv ? `#${nf(rv)}` : '-', C.line);
    const nm = nameIn(g);
    panel(c, 40, 170, 550, 460, 'Classement messages', '14 derniers jours', C.msg);
    ranking(c, 60, 232, 510, top(all14, 0, 8), 0, nm, C.msg, '', uid);
    panel(c, 610, 170, 550, 460, 'Classement vocal', '14 derniers jours', C.voc);
    ranking(c, 630, 232, 510, top(all14, 1, 8), 1, nm, C.voc, '', uid);
  }
  footer(c, gid);
  return c.png();
}

// ---------- Serveur ----------
async function guild(g, page = 'g') {
  const gid = g.id, c = toile(W, H);
  await background(c, g);
  const u1 = t.users(gid, 1), u7 = t.users(gid, 7), u14 = t.users(gid, 14);
  const tot = all => Object.values(all).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
  const T1 = tot(u1), T7 = tot(u7), T14 = tot(u14), s = t.series(gid, 14);
  if (page !== 's') await known(g, [...new Set([...top(u14, 0, 8), ...top(u14, 1, 8)].map(([id]) => id))]);

  round(c, await picture(g.iconURL({ extension: 'png', size: 128, forceStatic: true })), 85, 75, 42);
  lifted(c, clean(g.name), 145, 70, 36, C.white, { max: 420 });
  lifted(c, `Créé le ${date(g.createdTimestamp)}`, 147, 100, 17, '#ebe7ff', { w: 500 });
  const inVoice = g.voiceStates.cache.filter(v => v.channelId && !v.member?.user?.bot).size;
  const active = all => Object.values(all).filter(a => a[0] || a[1]).length;

  if (page === 'g') {
    chip(c, 610, 40, 180, 'Membres', nf(g.memberCount), C.msg);
    chip(c, 800, 40, 180, 'En vocal', nf(inVoice), C.voc);
    chip(c, 990, 40, 170, 'Actifs sur 14 jours', nf(active(u14)), C.line);
    panel(c, 40, 170, 360, 220, 'Messages', null, C.msg);
    [['Aujourd’hui', T1], ['7 jours', T7], ['14 jours', T14]].forEach(([l, a], k) => row(c, 60, 228 + k * 52, 320, l, nf(a[0]), 'messages', C.msg));
    panel(c, 420, 170, 360, 220, 'Vocal', null, C.voc);
    [['Aujourd’hui', T1], ['7 jours', T7], ['14 jours', T14]].forEach(([l, a], k) => row(c, 440, 228 + k * 52, 320, l, hrs(a[1]), 'heures', C.voc));
    panel(c, 800, 170, 360, 220, 'Membres actifs', null, C.voc);
    [['Aujourd’hui', u1], ['7 jours', u7], ['14 jours', u14]].forEach(([l, a], k) => row(c, 820, 228 + k * 52, 320, l, nf(active(a)), 'membres'));
    panel(c, 40, 410, 470, 220, 'Membres les plus actifs', '14 derniers jours', C.line);
    const nm = nameIn(g);
    for (const [k, i, label] of [[0, 0, 'Messages'], [1, 1, 'Vocal']]) {
      const ry = 466 + k * 74, best = top(u14, i, 1)[0];
      box(c, 60, ry, 430, 62, C.chip, 12);
      text(c, label, 80, ry + 39, 16, C.muted, { w: 500 });
      text(c, best ? nm(best[0]) : 'Aucune donnée', 180, ry + 39, 18, best ? C.text : C.dim, { max: 180 });
      if (best) text(c, i ? `${hrs(best[1][1])} h` : nf(best[1][0]), 470, ry + 39, 18, i ? C.voc : C.msg, { align: 'right' });
    }
    panel(c, 530, 410, 630, 220, 'Activité quotidienne', null, C.msg);
    legend(c, 950, 444);
    chart(c, 560, 470, 570, 110, s);
  } else if (page === 'r') {
    const nm = nameIn(g);
    panel(c, 40, 170, 550, 460, 'Classement messages', '14 derniers jours', C.msg);
    ranking(c, 60, 232, 510, top(u14, 0, 8), 0, nm, C.msg);
    panel(c, 610, 170, 550, 460, 'Classement vocal', '14 derniers jours', C.voc);
    ranking(c, 630, 232, 510, top(u14, 1, 8), 1, nm, C.voc);
  } else {
    const ch = t.channels(gid, 14), cn = chanName(g);
    panel(c, 40, 170, 550, 460, 'Salons textuels', '14 derniers jours', C.msg);
    ranking(c, 60, 232, 510, top(ch, 0, 8), 0, id => `#${cn(id)}`, C.msg);
    panel(c, 610, 170, 550, 460, 'Salons vocaux', '14 derniers jours', C.voc);
    ranking(c, 630, 232, 510, top(ch, 1, 8), 1, cn, C.voc);
  }
  footer(c, gid);
  return c.png();
}


// ---------- Top en image (messages, vocal, duos) ----------
async function topImage(g, { kind = 'm', days = 7, size = 10, label = '' } = {}) {
  const gid = g.id, c = toile(W, H);
  await background(c, g);
  const i = kind === 'v' ? 1 : 0, color = kind === 'v' ? C.voc : C.msg;
  let rows, prev;
  if (kind === 'd') {
    const sc = a => a[4] / 60 + (a[0] + a[1]) * 3 + (a[2] + a[3]) * 2;
    const all = t.pairs(gid, days), before = Object.entries(t.pairs(gid, days, days)).sort((a, b) => sc(b[1]) - sc(a[1])).map(([k]) => k);
    rows = Object.entries(all).map(([k, a]) => [k, sc(a), a]).filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, size);
    prev = k => { const r = before.indexOf(k); return r < 0 ? null : r + 1; };
  } else {
    const all = t.users(gid, days), before = t.users(gid, days, days);
    rows = Object.entries(all).filter(([, a]) => (a[i] || 0) > 0).sort((a, b) => b[1][i] - a[1][i]).slice(0, size).map(([k, a]) => [k, a[i], a]);
    prev = k => rank(before, k, i);
  }
  const ids = [...new Set(rows.flatMap(([k]) => k.split('|')))];
  await known(g, ids);
  const nm = nameIn(g);
  const nameOf = k => k.split('|').map(nm).join(' et ');
  const valueOf = r => (kind === 'd' ? `${hrs(r[2][4])} h ensemble` : i ? `${hrs(r[1])} h` : `${nf(r[1])} messages`);
  const face = id => { const m = g.members.cache.get(id); return picture(m?.displayAvatarURL({ extension: 'png', size: 128, forceStatic: true })); };
  const faces = await Promise.all(ids.map(id => face(id).then(p => [id, p])));
  const F = new Map(faces);
  const avatarAt = (k, cx, cy, r) => {
    const [a, b] = k.split('|');
    if (b) { round(c, F.get(b), cx + r * 0.55, cy, r * 0.8, C.panel); round(c, F.get(a), cx - r * 0.55, cy, r * 0.8, C.panel); }
    else round(c, F.get(a), cx, cy, r, C.panel);
  };
  const badge = (k, r, x, y) => {
    const was = prev(k), d = was ? was - r : null;
    const s = d === null ? 'nouveau' : d === 0 ? '=' : d > 0 ? `+${d}` : String(d);
    text(c, s, x, y, 13, d > 0 ? C.text : C.muted, { w: 500, align: 'right' });
  };

  const title = { m: 'Top messages', v: 'Top vocal', d: 'Top duos' }[kind];
  lifted(c, title, 40, 70, 36, C.white);
  lifted(c, `${clean(g.name)}, ${label.toLowerCase()}`, 42, 100, 17, '#ebe7ff', { w: 500, max: 600 });
  chip(c, 990, 36, 170, 'Classement', `Top ${size}`, color);
  if (!rows.length) {
    box(c, 40, 170, 1120, 460, C.panel, 18, true);
    text(c, 'Aucune donnée sur la période', 600, 410, 22, C.muted, { align: 'center' });
    footer(c, gid);
    return c.png();
  }
  // Podium : le premier en grand, puis le deuxième et le troisième.
  const card = (r, x, y, w, h, big) => {
    const row = rows[r - 1];
    box(c, x, y, w, h, C.panel, 18, true);
    if (!row) { text(c, '-', x + w / 2, y + h / 2 + 8, 22, C.dim, { align: 'center' }); return; }
    c.disc(x + 30, y + 30, 15, MEDAL[r - 1]);
    text(c, String(r), x + 30, y + 37, 17, C.white, { align: 'center' });
    avatarAt(row[0], x + w / 2, y + (big ? 78 : 58), big ? 46 : 32);
    text(c, nameOf(row[0]), x + w / 2, y + (big ? 158 : 116), big ? 21 : 16, C.text, { align: 'center', max: w - 30 });
    text(c, valueOf(row), x + w / 2, y + (big ? 192 : 142), big ? 26 : 17, color, { align: 'center', max: w - 30 });
    badge(row[0], r, x + w - 18, y + 30);
  };
  card(1, 40, 170, 440, 230, true);
  card(2, 40, 416, 212, 214, false);
  card(3, 268, 416, 212, 214, false);
  // La suite du classement à droite.
  const rest = rows.slice(3), gap = 8, rh = rest.length ? Math.min(50, (460 - gap * (rest.length - 1)) / rest.length) : 50;
  const max = rows[0][1] || 1;
  rest.forEach((row, k) => {
    const r = k + 4, y = 170 + k * (rh + gap), mid = y + rh / 2, fs = rh >= 40 ? 16 : 13;
    box(c, 500, y, 660, rh, C.panel, Math.min(14, rh / 2), false);
    text(c, String(r), 528, mid + 6, fs, C.muted, { align: 'center' });
    if (rh >= 30) avatarAt(row[0], 568, mid, Math.min(16, rh / 2 - 4));
    const nx = rh >= 30 ? 596 : 552;
    text(c, nameOf(row[0]), nx, mid + (rh >= 40 ? -2 : 5), fs, C.text, { max: 300 });
    if (rh >= 40) box(c, nx, mid + 8, Math.max(6, 300 * (row[1] / max)), 5, color, 2);
    text(c, valueOf(row), 1080, mid + 6, fs, C.text, { align: 'right' });
    badge(row[0], r, 1146, mid + 5);
  });
  footer(c, gid);
  return c.png();
}

// ---------- Membres : évolution, arrivées et départs ----------
const COME = '#5fc98f', GO = '#e8697c';
function tag(c, x, w, label, value, color) {
  box(c, x, 40, w, 70, C.panel, 16, true);
  c.disc(x + 22, 62, 5, color);
  text(c, label, x + 34, 67, 14, C.muted, { w: 500 });
  text(c, value, x + 17, 96, 23, C.text, { max: w - 30 });
}
async function members(g, days = 14) {
  const c = toile(W, H);
  await background(c, g);
  const { list, from } = t.growth(g, days);
  const come = list.reduce((a, d) => a + d.j, 0), gone = list.reduce((a, d) => a + d.l, 0);
  round(c, await picture(g.iconURL({ extension: 'png', size: 128, forceStatic: true })), 85, 75, 42);
  lifted(c, clean(g.name), 145, 70, 36, C.white, { max: 420 });
  lifted(c, 'Membres', 147, 100, 17, '#ebe7ff', { w: 500 });
  tag(c, 590, 180, 'Membres', nf(g.memberCount), C.msg);
  tag(c, 785, 180, 'Arrivées', nf(come), COME);
  tag(c, 980, 180, 'Départs', nf(gone), GO);

  box(c, 40, 150, 1120, 470, C.panel, 18, true);
  const x0 = 110, x1 = 1136, y0 = 186, y1 = 574, slot = (x1 - x0) / list.length, max = Math.max(4, ...list.map(d => d.n));
  for (let k = 0; k <= 4; k++) {
    const y = y1 - ((y1 - y0) * k) / 4;
    c.box(x0, Math.round(y), x1 - x0, 1, k ? '#2c2a4a' : C.line);
    text(c, nf(Math.round((max * k) / 4)), x0 - 14, y + 5, 14, C.muted, { w: 500, align: 'right' });
  }
  const mid = k => x0 + slot * (k + 0.5), pts = list.map((d, k) => [mid(k), y1 - ((y1 - y0) * d.n) / max]);
  if (pts.length === 1) { pts[0][0] = x0; pts.push([x1, pts[0][1]]); }
  c.area(pts, y1, C.msg, 0.4, 0.04);
  // Arrivées et départs : leur propre échelle (le nombre est écrit au-dessus), sous la courbe.
  const most = Math.max(1, ...list.map(d => Math.max(d.j, d.l))), bw = Math.min(20, slot * 0.36), room = (y1 - y0) * 0.55;
  list.forEach((d, k) => {
    for (const [v, side, color] of [[d.j, -1, COME], [d.l, 1, GO]]) {
      if (!v) continue;
      const h = Math.max(5, (room * v) / most), bx = mid(k) + (side < 0 ? -bw - 1 : 1);
      c.box(bx, y1 - h, bw, h, color, Math.min(4, bw / 3));
      if (slot >= 34) text(c, nf(v), bx + bw / 2, y1 - h - 7, 13, C.text, { align: 'center' });
    }
  });
  c.line(pts, C.msg, 3);
  if (list.length <= 30) for (const [px, py] of pts) c.disc(px, py, 4, C.msg);
  const step = Math.max(1, Math.ceil(list.length / 8));
  for (let k = list.length - 1; k >= 0; k -= step) text(c, short(list[k].day), mid(k), y1 + 26, 14, C.muted, { w: 500, align: 'center' });
  lifted(c, `${days === 1 ? 'Aujourd’hui' : `${days} derniers jours`}, heure de Paris${list[0].day < from ? `. Départs comptés depuis le ${short(from)}` : ''}`, W - 40, H - 22, 14, '#e4e0ff', { w: 500, align: 'right' });
  return c.png();
}

// Prépare le fond de chaque serveur au démarrage : la première commande répond aussi vite que les suivantes.
async function warm(guild) {
  const c = toile(W, H);
  await background(c, guild);
}

// La même image redemandée dans les 20 secondes est renvoyée telle quelle, sans la redessiner.
const ready = new Map();
function kept(key, draw) {
  const now = Date.now(), hit = ready.get(key);
  if (hit && now - hit.at < 20000) return hit.image;
  for (const [k, v] of ready) if (now - v.at >= 20000) ready.delete(k);
  if (ready.size >= 40) ready.delete(ready.keys().next().value);
  const image = draw();
  ready.set(key, { at: now, image });
  image.catch(() => ready.delete(key));
  return image;
}

module.exports = {
  warm, BACKS,
  user: (m, page = 'g') => kept(`u:${m.guild.id}:${m.id}:${page}`, () => user(m, page)),
  guild: (g, page = 'g') => kept(`g:${g.id}:${page}`, () => guild(g, page)),
  members: (g, days = 14) => kept(`m:${g.id}:${days}`, () => members(g, days)),
  top: (g, o = {}) => kept(`t:${g.id}:${o.kind}:${o.days}:${o.size}`, () => topImage(g, o)),
};
