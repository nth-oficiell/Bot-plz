// Les deux images du tribunal : la carte d'un signalement et le classement des agents.
const { toile, hasNoto, measure } = require('./toile');
const { picture } = require('./photos');
const { heure, jour } = require('./outils');

const W = 1100, L = 48, R = W - L;
const C = { back: '#17181b', card: '#202226', line: '#2d3036', ring: '#3a3e45', text: '#f0f0f2', soft: '#c6c8cd', muted: '#92959d', rank: '#c9a96e' };
// Une couleur discrète par état : le filet et le petit texte, rien d'autre.
const ACCENT = { attente: '#d0a15a', traite: '#7fb295', refuse: '#9a9da5', troll: '#a995cf', sanction: '#cf8380', neutre: '#9a9da5' };

// Les caractères inconnus de la police sont retirés : jamais de carré vide.
function net(...noms) {
  for (const s of noms) {
    const out = [...String(s || '').normalize('NFKC')].filter(ch => ch === ' ' || hasNoto(ch)).join('').replace(/\s+/g, ' ').trim();
    if (out) return out;
  }
  return '';
}
const txt = (c, s, x, y, size, color = C.text, o = {}) => c.text(s, x, y, size, color, { w: 'n5', ...o });
const gras = (c, s, x, y, size, color = C.text, o = {}) => c.text(s, x, y, size, color, { w: 'n7', ...o });
const petit = (c, s, x, y, color = C.muted, o = {}) => gras(c, s, x, y, 15, color, { gap: 1.2, ...o });
function cadre(c, x, y, w, h) { c.box(x, y, w, h, C.line, 18); c.box(x + 1.5, y + 1.5, w - 3, h - 3, C.card, 16.5); }
async function avatar(c, x, y, r, qui) {
  const img = await picture(qui?.avatar, 5000, C.card);
  c.disc(x, y, r + 2, C.ring);
  c.disc(x, y, r, C.card, img);
  if (!img) gras(c, (/[\p{L}\p{N}]/u.exec(net(qui?.name))?.[0] || '?').toUpperCase(), x, y + r * 0.36, r, C.muted, { align: 'center' });
}
// Deux lignes au plus, coupées aux mots ; un mot trop long est coupé.
function lignes(s, large, size, max = 2) {
  const mots = net(s).split(' ').filter(Boolean), out = [];
  let cur = '';
  for (const m of mots) {
    const essai = cur ? `${cur} ${m}` : m;
    if (measure(essai, size, 'n5') <= large) { cur = essai; continue; }
    if (cur) out.push(cur);
    cur = m;
    while (measure(cur, size, 'n5') > large) {
      let k = [...cur].length - 1;
      while (k > 1 && measure([...cur].slice(0, k).join(''), size, 'n5') > large) k--;
      out.push([...cur].slice(0, k).join(''));
      cur = [...cur].slice(k).join('');
    }
  }
  if (cur) out.push(cur);
  if (out.length > max) { out.length = max; let last = out[max - 1]; while (last && measure(`${last}…`, size, 'n5') > large) last = [...last].slice(0, -1).join(''); out[max - 1] = `${last.trimEnd()}…`; }
  return out;
}

// v : { titre, etat, neutre, ligne, cible: { name, user, avatar }, auteur: { name, avatar }, salon, date, raison, serveur, numero, pied }
async function carte(v) {
  const H = 640, c = toile(W, H), accent = ACCENT[v.neutre ? 'neutre' : v.etat] || ACCENT.neutre;
  c.box(0, 0, W, H, C.back);
  petit(c, 'SIGNALEMENT VOCAL', L, 62, accent);
  gras(c, net(v.titre) || 'Signalement', L, 122, 54, C.text, { max: W - 2 * L });
  c.box(L, 142, 72, 5, accent, 2.5);
  txt(c, net(v.ligne), L, 184, 23, C.soft, { max: W - 2 * L });

  cadre(c, L, 208, R - L, 128);
  await avatar(c, L + 70, 272, 42, v.cible);
  gras(c, net(v.cible.name, v.cible.user, 'Membre'), L + 134, 268, 38, C.text, { max: R - L - 170 });
  txt(c, v.cible.user ? `@${net(v.cible.user)} · Membre signalé` : 'Membre signalé', L + 134, 305, 20, C.muted, { max: R - L - 170 });

  const w = (R - L - 32) / 3;
  const cases = ['SIGNALÉ PAR', 'SALON', 'DATE'];
  for (let k = 0; k < 3; k++) {
    const x = L + k * (w + 16);
    cadre(c, x, 352, w, 100);
    petit(c, cases[k], x + 24, 386);
    if (k === 0) { await avatar(c, x + 40, 420, 16, v.auteur); gras(c, net(v.auteur.name, 'Membre'), x + 68, 428, 24, C.text, { max: w - 88 }); }
    else gras(c, net(k === 1 ? v.salon : v.date) || 'Aucun', x + 24, 428, 24, C.text, { max: w - 44 });
  }

  cadre(c, L, 468, R - L, 108);
  const raison = lignes(v.raison ? `« ${v.raison} »` : '', R - L - 60, 25);
  if (!raison.length) txt(c, 'Aucune raison donnée', L + 30, 531, 23, C.muted);
  raison.forEach((l, k) => txt(c, l, L + 30, (raison.length === 1 ? 531 : 513) + k * 37, 25, C.text));

  txt(c, [net(v.serveur), net(v.pied)].filter(Boolean).join(' · '), L, 615, 18, C.muted, { max: 700 });
  txt(c, `Signalement n° ${v.numero}`, R, 615, 18, C.muted, { align: 'right' });
  return c.png();
}

// v : { periode, total, agents, actifs: [{ name, avatar, val }], rapides: [{ … val, detail }], date, serveur, pied }
async function classement(v) {
  const rangs = Math.max(v.actifs.length, v.rapides.length, 3), pas = 58, haut = 196, bas = haut + 92 + rangs * pas, H = bas + 64, c = toile(W, H);
  c.box(0, 0, W, H, C.back);
  petit(c, 'TRIBUNAL · SIGNALEMENTS VOCAUX', L, 62, ACCENT.attente);
  gras(c, 'Classement des agents', L, 122, 50, C.text, { max: W - 2 * L });
  c.box(L, 142, 72, 5, ACCENT.attente, 2.5);
  const s = n => (n > 1 ? 's' : '');
  txt(c, `${v.total} signalement${s(v.total)} traité${s(v.total)} par ${v.agents} agent${s(v.agents)} · ${v.periode}`, L, 176, 21, C.soft, { max: W - 2 * L });
  const w = (R - L - 20) / 2;
  const colonnes = [['LES PLUS ACTIFS', 'Signalements traités', v.actifs], ['LES PLUS RÉACTIFS', 'Temps moyen, dès 3 signalements', v.rapides]];
  for (let k = 0; k < 2; k++) {
    const [titre, sous, liste] = colonnes[k], x = L + k * (w + 20);
    cadre(c, x, haut, w, bas - haut);
    petit(c, titre, x + 24, haut + 38, C.text);
    txt(c, sous, x + 24, haut + 66, 17, C.muted);
    c.box(x + 24, haut + 80, w - 48, 1.5, C.line);
    if (!liste.length) txt(c, 'Personne pour l’instant', x + 24, haut + 124, 20, C.muted);
    for (let n = 0; n < liste.length; n++) {
      const a = liste[n], y = haut + 92 + n * pas;
      gras(c, String(n + 1), x + 38, y + 34, 21, n < 3 ? C.rank : C.muted, { align: 'center' });
      await avatar(c, x + 84, y + 27, 19, a);
      const large = gras(c, a.val, x + w - 24, y + 35, 22, C.text, { align: 'right' });
      const place = w - 118 - 24 - large - 16;
      gras(c, net(a.name, 'Agent'), x + 118, y + (a.detail ? 27 : 34), 21, C.soft, { max: place });
      if (a.detail) txt(c, a.detail, x + 118, y + 48, 15, C.muted, { max: place });
    }
  }
  txt(c, `Mis à jour le ${jour(v.date, true)} à ${heure(v.date)}`, L, H - 24, 18, C.muted);
  txt(c, [net(v.serveur), net(v.pied)].filter(Boolean).join(' · '), R, H - 24, 18, C.muted, { align: 'right', max: 600 });
  return c.png();
}

module.exports = { carte, classement, net };
