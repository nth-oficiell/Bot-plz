// Les stats en images (pureimage, sans emoji) : carte d'un membre et carte du serveur, plusieurs pages.
const path = require('path');
const { PassThrough, Readable } = require('stream');
const P = require('pureimage');
const t = require('./tracker');

const W = 1200, H = 680;
// Thème Aurore (le même que le panel) : fond violet très sombre, aurore violette, cyan et rose,
// la bannière du serveur derrière à 70 %, cartes violettes, touches de couleur ludiques.
const C = { panel: '#1a1830', line: '#2f2b52', text: '#f5f5f7', muted: '#aaa6cc', dim: '#7d7a9c', msg: '#b3a6ff', voc: '#67e8f9', teal: '#0891b2', pink: '#db2777', violet: '#6a56e0', chip: '#242140', white: '#ffffff', shadow: '#07060f' };
const FUN = ['#b3a6ff', '#67e8f9', '#f472b6', '#8b7cff', '#22d3ee', '#c4b5fd'];
const MEDAL = ['#f5b301', '#a7b0c0', '#d0803c'];

let fonts = false;
function loadFonts() {
  if (fonts) return;
  for (const w of [500, 600]) P.registerFont(path.join(__dirname, '..', 'assets', 'fonts', `fredoka-${w}.ttf`), `Sf${w}`).loadSync();
  fonts = true;
}

// Les polices n'ont que l'alphabet latin : le reste (emojis, symboles) est retiré des pseudos.
const clean = s => String(s || '').normalize('NFKC').replace(/[^\u0020-\u024F\u2019]/g, '').replace(/\s+/g, ' ').trim() || 'Membre';
const nf = n => Number(n || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ');
const hrs = s => (s / 3600).toLocaleString('fr-FR', { maximumFractionDigits: s >= 36000 ? 0 : s >= 3600 ? 1 : 2 }).replace(/\u202f|\u00a0/g, ' ');
const date = ts => new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' });
const stamp = () => new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', ' à ');
const short = k => `${k.slice(8, 10)}/${k.slice(5, 7)}`;

// Rectangle arrondi plein écrit directement dans les pixels (le dessin normal de pureimage mélange
// chaque pixel un par un, c'est ce qui rendait l'image lente). Bords des coins adoucis.
const rgb = hex => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
function rr(c, x, y, w, h, r) {
  const img = c.__img, col = typeof c.fillStyle === 'string' && /^#[0-9a-f]{6}$/i.test(c.fillStyle) ? rgb(c.fillStyle) : null;
  if (!img || !col) return slowRR(c, x, y, w, h, r);
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  const d = img.data, x0 = Math.max(0, Math.floor(x)), x1 = Math.min(W, Math.ceil(x + w)), y0 = Math.max(0, Math.floor(y)), y1 = Math.min(H, Math.ceil(y + h));
  for (let py = y0; py < y1; py++) {
    const cy = py + 0.5;
    for (let px = x0; px < x1; px++) {
      const cx = px + 0.5;
      let a = 1;
      const kx = cx < x + r ? x + r : cx > x + w - r ? x + w - r : null;
      const ky = cy < y + r ? y + r : cy > y + h - r ? y + h - r : null;
      if (kx !== null && ky !== null) a = Math.max(0, Math.min(1, r - Math.hypot(cx - kx, cy - ky) + 0.5));
      if (!a) continue;
      const i = (py * W + px) * 4;
      if (a >= 1) { d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255; }
      else { d[i] += (col[0] - d[i]) * a; d[i + 1] += (col[1] - d[i + 1]) * a; d[i + 2] += (col[2] - d[i + 2]) * a; d[i + 3] = 255; }
    }
  }
}
function slowRR(c, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.fillRect(x + r, y, w - 2 * r, h);
  c.fillRect(x, y + r, w, h - 2 * r);
  for (const [cx, cy] of [[x + r, y + r], [x + w - r, y + r], [x + r, y + h - r], [x + w - r, y + h - r]]) { c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); }
}
function box(c, x, y, w, h, fill = C.panel, r = 16, shadow = false) {
  // Pleins, sans transparence.
  if (shadow) { c.fillStyle = C.shadow; rr(c, x + 4, y + 6, w, h, r); }
  c.fillStyle = fill; rr(c, x, y, w, h, r);
}
function text(c, s, x, y, size, color = C.text, { w = 600, align = 'left', max } = {}) {
  c.font = `${size}px Sf${w}`; c.fillStyle = color;
  let str = String(s);
  if (max) while (str.length > 1 && c.measureText(str).width > max) str = `${str.slice(0, -2)}…`;
  const width = c.measureText(str).width;
  c.fillText(str, align === 'right' ? x - width : align === 'center' ? x - width / 2 : x, y);
  return width;
}
function panel(c, x, y, w, h, title, right, color = C.violet) {
  box(c, x, y, w, h, C.panel, 22, true);
  c.font = '18px Sf600';
  const tw = c.measureText(title).width;
  box(c, x + 16, y + 14, tw + 32, 34, color, 17);
  text(c, title, x + 32, y + 38, 18, C.white);
  if (right) text(c, right, x + w - 20, y + 38, 15, C.muted, { w: 500, align: 'right' });
}
// Une ligne « étiquette | valeur » comme une petite pastille.
function row(c, x, y, w, label, value, unit, color = C.text) {
  box(c, x, y, w, 44, C.chip, 14);
  text(c, label, x + 16, y + 29, 17, C.muted, { w: 500 });
  const vw = text(c, value, x + 118, y + 30, 21, color);
  if (unit) text(c, unit, x + 126 + vw, y + 29, 15, C.muted, { w: 500 });
}
const banners = new Map(); // serveur -> { url, at, img } : la bannière décodée, gardée 10 minutes
async function bannerOf(guild) {
  const hit = banners.get(guild.id);
  if (hit && Date.now() - hit.at < 600000) return hit;
  // La bannière du serveur (celle en haut de la liste des salons), relue sur Discord toutes les 10 minutes.
  const fresh = await guild.fetch().catch(() => guild);
  const url = fresh.bannerURL?.({ extension: 'png', size: 1024, forceStatic: true }) || null;
  const img = url ? (hit?.url === url && hit.img ? hit.img : await picture(url, 10000)) : null;
  const out = { url, at: Date.now(), img };
  banners.set(guild.id, out);
  return out;
}
// Le fond (aurore, bannière, étincelles) coûte cher à dessiner : il est gardé tout fait, par serveur.
const backs = new Map(); // serveur -> { url, at, data }
async function background(c, guild, img) {
  const b = await bannerOf(guild);
  const kept = backs.get(guild.id);
  if (kept && kept.url === b.url && Date.now() - kept.at < 600000) { img.data.set(kept.data); return; }
  // L'aurore : trois halos doux, dessinés en petit (4 fois moins) puis agrandis, c'est bien plus rapide.
  const q = 4, small = P.make(W / q, H / q), sc = small.getContext('2d');
  sc.fillStyle = '#0e0d1a'; sc.fillRect(0, 0, W / q, H / q);
  for (const [x, y, r, color] of [[150, 120, 520, '139,124,255,0.45'], [1060, 80, 420, '34,211,238,0.22'], [840, 640, 560, '236,72,153,0.26']]) {
    const g = sc.createRadialGradient(x / q, y / q, 0, x / q, y / q, r / q);
    g.addColorStop(0, `rgba(${color})`); g.addColorStop(1, `rgba(${color.split(',').slice(0, 3).join(',')},0)`);
    sc.fillStyle = g; sc.fillRect(0, 0, W / q, H / q);
  }
  c.drawImage(small, 0, 0, W / q, H / q, 0, 0, W, H);
  // La bannière du serveur, en entier sur l'image (recadrée), à 70 %.
  if (b.img) {
    const k = Math.max(W / b.img.width, H / b.img.height), sw = W / k, sh = H / k;
    c.globalAlpha = 0.7;
    c.drawImage(b.img, (b.img.width - sw) / 2, (b.img.height - sh) / 2, sw, sh, 0, 0, W, H);
    c.globalAlpha = 1;
  }
  // Quelques étincelles.
  let s = 11;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const colors = ['#b3a6ff', '#67e8f9', '#f9a8d4', '#ffffff'];
  for (let k = 0; k < 45; k++) {
    const x = rnd() * W, y = rnd() * H, z = rnd() * 2.2 + 0.8;
    if (x < 600 && y < 135) continue;
    c.fillStyle = colors[k % colors.length]; c.beginPath(); c.arc(x, y, z, 0, Math.PI * 2); c.fill();
  }
  backs.set(guild.id, { url: b.url, at: Date.now(), data: new Uint8Array(img.data) });
}
// Texte lisible sur la bannière : une ombre sombre dessous.
function lifted(c, s, x, y, size, color, opts = {}) {
  text(c, s, x + 2, y + 2, size, '#07060f', opts);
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
  if (hit && Date.now() - hit.at < 600000) return hit.img;
  const img = await download(url, ms);
  if (pics.size > 300) pics.clear();
  pics.set(url, { at: Date.now(), img });
  return img;
}
async function download(url, ms) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await P.decodePNGFromStream(Readable.from(Buffer.from(await r.arrayBuffer())));
  } catch { return null; }
}
function round(c, img, cx, cy, r, ring = C.white) {
  c.fillStyle = ring; c.beginPath(); c.arc(cx, cy, r + 4, 0, Math.PI * 2); c.fill();
  if (img) { c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip(); c.drawImage(img, cx - r, cy - r, r * 2, r * 2); c.restore(); }
  else { c.fillStyle = C.chip; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); }
}
function chip(c, x, y, w, label, value, color = C.pink) {
  box(c, x, y, w, 70, color, 20, true);
  text(c, label, x + w / 2, y + 26, 14, '#ece8ff', { w: 500, align: 'center' });
  text(c, value, x + w / 2, y + 55, 21, C.white, { align: 'center', max: w - 20 });
}
// Courbes messages / vocal sur 14 jours, chacune à sa propre échelle.
function chart(c, x, y, w, h, s) {
  c.strokeStyle = C.line; c.lineWidth = 1;
  for (let k = 0; k <= 3; k++) { c.beginPath(); c.moveTo(x, y + (h * k) / 3); c.lineTo(x + w, y + (h * k) / 3); c.stroke(); }
  for (const [i, color] of [[1, C.msg], [2, C.voc]]) {
    const vals = s.map(d => d[i]), max = Math.max(1, ...vals);
    c.strokeStyle = color; c.lineWidth = 3; c.beginPath();
    vals.forEach((v, k) => { const px = x + (w * k) / Math.max(1, vals.length - 1), py = y + h - (h * v) / max; if (k) c.lineTo(px, py); else c.moveTo(px, py); });
    c.stroke();
    c.fillStyle = color;
    vals.forEach((v, k) => { c.beginPath(); c.arc(x + (w * k) / Math.max(1, vals.length - 1), y + h - (h * v) / max, 5, 0, Math.PI * 2); c.fill(); });
  }
  s.forEach((d, k) => { if (k % 2 === 0 || k === s.length - 1) text(c, short(d[0]), x + (w * k) / Math.max(1, s.length - 1), y + h + 22, 13, C.dim, { w: 500, align: 'center' }); });
}
function legend(c, x, y) {
  for (const [label, color] of [['Messages', C.msg], ['Vocal', C.voc]]) {
    c.fillStyle = color; c.beginPath(); c.arc(x, y - 5, 5, 0, Math.PI * 2); c.fill();
    x += 12 + text(c, label, x + 10, y, 14, C.muted, { w: 500 }) + 18;
  }
}
// Barres par jour (une seule série).
function bars(c, x, y, w, h, vals, labels, color, fmt) {
  const max = Math.max(1, ...vals), gap = 10, bw = (w - gap * (vals.length - 1)) / vals.length;
  vals.forEach((v, k) => {
    const bh = Math.max(4, (h * v) / max), bx = x + k * (bw + gap);
    box(c, bx, y + h - bh, bw, bh, v ? FUN[k % FUN.length] : C.chip, Math.min(12, bw / 2));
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
    if (k < 3) { c.fillStyle = MEDAL[k]; c.beginPath(); c.arc(x + 26, ry + 20, 15, 0, Math.PI * 2); c.fill(); }
    text(c, String(k + 1), x + 26, ry + 27, 17, k < 3 ? C.white : C.muted, { align: 'center' });
    text(c, nameOf(id), x + 50, ry + 22, 16, C.text, { max: w - 220 });
    box(c, x + 50, ry + 28, Math.max(8, (w - 220) * (a[i] / max)), 6, color, 3);
    const val = i ? `${hrs(a[i])} h` : nf(a[i]);
    text(c, val, x + w - 18, ry + 27, 17, C.text, { align: 'right' });
  });
  void unit;
}
async function png(img) {
  const out = new PassThrough(), parts = []; out.on('data', d => parts.push(d));
  await P.encodePNGToStream(img, out);
  return Buffer.concat(parts);
}
const nameIn = guild => id => clean(guild.members.cache.get(id)?.displayName || guild.client.users.cache.get(id)?.username || 'Ancien membre');
const chanName = guild => id => { const ch = guild.channels.cache.get(id); return ch ? clean(ch.name) : 'salon supprimé'; };

// ---------- Membre ----------
async function user(member, page = 'g') {
  loadFonts();
  const g = member.guild, gid = g.id, uid = member.id;
  const img = P.make(W, H), c = img.getContext('2d');
  c.__img = img;
  await background(c, g, img);
  const all14 = t.users(gid, 14), d1 = t.users(gid, 1)[uid] || [0, 0], d7 = t.users(gid, 7)[uid] || [0, 0], d14 = all14[uid] || [0, 0];
  const s = t.series(gid, 14, uid), uc = t.userChannels(gid, uid, 14);
  await Promise.all(page === 'r' ? [...new Set([...top(all14, 0, 8), ...top(all14, 1, 8)].map(([id]) => id))].map(id => g.members.fetch(id).catch(() => null)) : []);

  round(c, await picture(member.displayAvatarURL({ extension: 'png', size: 128, forceStatic: true })), 85, 75, 42);
  lifted(c, clean(member.displayName || member.user.username), 145, 70, 36, C.white, { max: 420 });
  lifted(c, `@${clean(member.user.username)} sur ${clean(g.name)}`, 147, 100, 17, '#ebe7ff', { w: 500, max: 420 });

  if (page === 'g') {
    const st = t.streak(gid, uid);
    chip(c, 610, 40, 180, 'Compte créé', date(member.user.createdTimestamp), C.violet);
    chip(c, 800, 40, 180, 'Membre depuis', member.joinedTimestamp ? date(member.joinedTimestamp) : '-', C.teal);
    chip(c, 990, 40, 170, 'Série d’activité', `${st} jour${st > 1 ? 's' : ''}`, C.pink);
    const total = `sur ${nf(g.memberCount)} membres`;
    panel(c, 40, 170, 360, 220, 'Classement', '14 derniers jours', C.pink);
    for (const [k, i, label] of [[0, 0, 'Messages'], [1, 1, 'Vocal']]) {
      const ry = 228 + k * 78, r = rank(all14, uid, i);
      box(c, 60, ry, 320, 66, C.chip, 12);
      text(c, label, 80, ry + 41, 19);
      text(c, r ? `#${nf(r)}` : '-', 360, ry + 34, 26, i ? C.voc : C.msg, { align: 'right' });
      text(c, total, 360, ry + 56, 13, C.muted, { w: 500, align: 'right' });
    }
    panel(c, 420, 170, 360, 220, 'Messages');
    [['Aujourd’hui', d1], ['7 jours', d7], ['14 jours', d14]].forEach(([l, a], k) => row(c, 440, 228 + k * 52, 320, l, nf(a[0]), a[0] > 1 ? 'messages' : 'message', C.msg));
    panel(c, 800, 170, 360, 220, 'Vocal', null, C.teal);
    [['Aujourd’hui', d1], ['7 jours', d7], ['14 jours', d14]].forEach(([l, a], k) => row(c, 820, 228 + k * 52, 320, l, hrs(a[1]), 'heures', C.voc));
    panel(c, 40, 410, 470, 220, 'Salons principaux', null, C.pink);
    const fm = top(uc, 0, 1)[0], fv = top(uc, 1, 1)[0], cn = chanName(g);
    for (const [k, label, f, val] of [[0, 'Textuel', fm, fm && `${nf(fm[1][0])} messages`], [1, 'Vocal', fv, fv && `${hrs(fv[1][1])} h`]]) {
      const ry = 466 + k * 74;
      box(c, 60, ry, 430, 62, C.chip, 12);
      text(c, label, 80, ry + 39, 16, C.muted, { w: 500 });
      text(c, f ? `${k ? '' : '#'}${cn(f[0])}` : 'Aucune donnée', 160, ry + 39, 18, f ? C.text : C.dim, { max: 200 });
      if (f) text(c, val, 470, ry + 39, 18, k ? C.voc : C.msg, { align: 'right' });
    }
    panel(c, 530, 410, 630, 220, 'Activité quotidienne', null, C.violet);
    legend(c, 950, 444);
    chart(c, 560, 470, 570, 110, s);
  } else if (page === 'm' || page === 'v') {
    const i = page === 'm' ? 0 : 1, color = i ? C.voc : C.msg;
    chip(c, 610, 40, 180, 'Aujourd’hui', i ? `${hrs(d1[1])} h` : nf(d1[0]), C.violet);
    chip(c, 800, 40, 180, '7 jours', i ? `${hrs(d7[1])} h` : nf(d7[0]), C.teal);
    chip(c, 990, 40, 170, '14 jours', i ? `${hrs(d14[1])} h` : nf(d14[0]), C.pink);
    panel(c, 40, 170, 1120, 260, i ? 'Temps vocal par jour' : 'Messages par jour', i ? 'heures' : 'messages', i ? C.teal : C.violet);
    bars(c, 70, 246, 1060, 136, s.map(d => d[i + 1]), s.map(d => short(d[0])), color, v => (i ? hrs(v) : nf(v)));
    panel(c, 40, 450, 1120, 180, i ? 'Salons vocaux les plus utilisés' : 'Salons textuels les plus utilisés', null, C.teal);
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
    chip(c, 800, 40, 180, 'Rang messages', rm ? `#${nf(rm)}` : '-', C.teal);
    chip(c, 990, 40, 170, 'Rang vocal', rv ? `#${nf(rv)}` : '-', C.pink);
    const nm = nameIn(g);
    panel(c, 40, 170, 550, 460, 'Classement messages', '14 derniers jours');
    ranking(c, 60, 232, 510, top(all14, 0, 8), 0, nm, C.msg, '', uid);
    panel(c, 610, 170, 550, 460, 'Classement vocal', '14 derniers jours', C.teal);
    ranking(c, 630, 232, 510, top(all14, 1, 8), 1, nm, C.voc, '', uid);
  }
  footer(c, gid);
  return png(img);
}

// ---------- Serveur ----------
async function guild(g, page = 'g') {
  loadFonts();
  const gid = g.id, img = P.make(W, H), c = img.getContext('2d');
  c.__img = img;
  await background(c, g, img);
  const u1 = t.users(gid, 1), u7 = t.users(gid, 7), u14 = t.users(gid, 14);
  const tot = all => Object.values(all).reduce((a, x) => [a[0] + x[0], a[1] + x[1]], [0, 0]);
  const T1 = tot(u1), T7 = tot(u7), T14 = tot(u14), s = t.series(gid, 14);
  await Promise.all(page !== 's' ? [...new Set([...top(u14, 0, 8), ...top(u14, 1, 8)].map(([id]) => id))].map(id => g.members.fetch(id).catch(() => null)) : []);

  round(c, await picture(g.iconURL({ extension: 'png', size: 128, forceStatic: true })), 85, 75, 42);
  lifted(c, clean(g.name), 145, 70, 36, C.white, { max: 420 });
  lifted(c, `Créé le ${date(g.createdTimestamp)}`, 147, 100, 17, '#ebe7ff', { w: 500 });
  const inVoice = g.voiceStates.cache.filter(v => v.channelId && !v.member?.user?.bot).size;
  const active = all => Object.values(all).filter(a => a[0] || a[1]).length;

  if (page === 'g') {
    chip(c, 610, 40, 180, 'Membres', nf(g.memberCount), C.violet);
    chip(c, 800, 40, 180, 'En vocal', nf(inVoice), C.teal);
    chip(c, 990, 40, 170, 'Actifs sur 14 jours', nf(active(u14)), C.pink);
    panel(c, 40, 170, 360, 220, 'Messages');
    [['Aujourd’hui', T1], ['7 jours', T7], ['14 jours', T14]].forEach(([l, a], k) => row(c, 60, 228 + k * 52, 320, l, nf(a[0]), 'messages', C.msg));
    panel(c, 420, 170, 360, 220, 'Vocal', null, C.teal);
    [['Aujourd’hui', T1], ['7 jours', T7], ['14 jours', T14]].forEach(([l, a], k) => row(c, 440, 228 + k * 52, 320, l, hrs(a[1]), 'heures', C.voc));
    panel(c, 800, 170, 360, 220, 'Membres actifs', null, C.teal);
    [['Aujourd’hui', u1], ['7 jours', u7], ['14 jours', u14]].forEach(([l, a], k) => row(c, 820, 228 + k * 52, 320, l, nf(active(a)), 'membres'));
    panel(c, 40, 410, 470, 220, 'Membres les plus actifs', '14 derniers jours', C.pink);
    const nm = nameIn(g);
    for (const [k, i, label] of [[0, 0, 'Messages'], [1, 1, 'Vocal']]) {
      const ry = 466 + k * 74, best = top(u14, i, 1)[0];
      box(c, 60, ry, 430, 62, C.chip, 12);
      text(c, label, 80, ry + 39, 16, C.muted, { w: 500 });
      text(c, best ? nm(best[0]) : 'Aucune donnée', 180, ry + 39, 18, best ? C.text : C.dim, { max: 180 });
      if (best) text(c, i ? `${hrs(best[1][1])} h` : nf(best[1][0]), 470, ry + 39, 18, i ? C.voc : C.msg, { align: 'right' });
    }
    panel(c, 530, 410, 630, 220, 'Activité quotidienne', null, C.violet);
    legend(c, 950, 444);
    chart(c, 560, 470, 570, 110, s);
  } else if (page === 'r') {
    const nm = nameIn(g);
    panel(c, 40, 170, 550, 460, 'Classement messages', '14 derniers jours');
    ranking(c, 60, 232, 510, top(u14, 0, 8), 0, nm, C.msg);
    panel(c, 610, 170, 550, 460, 'Classement vocal', '14 derniers jours', C.teal);
    ranking(c, 630, 232, 510, top(u14, 1, 8), 1, nm, C.voc);
  } else {
    const ch = t.channels(gid, 14), cn = chanName(g);
    panel(c, 40, 170, 550, 460, 'Salons textuels', '14 derniers jours');
    ranking(c, 60, 232, 510, top(ch, 0, 8), 0, id => `#${cn(id)}`, C.msg);
    panel(c, 610, 170, 550, 460, 'Salons vocaux', '14 derniers jours', C.teal);
    ranking(c, 630, 232, 510, top(ch, 1, 8), 1, cn, C.voc);
  }
  footer(c, gid);
  return png(img);
}

// Prépare le fond de chaque serveur au démarrage : la première commande répond aussi vite que les suivantes.
async function warm(guild) {
  loadFonts();
  const img = P.make(W, H);
  const c = img.getContext('2d');
  c.__img = img;
  await background(c, guild, img);
}

module.exports = { user, guild, warm };
