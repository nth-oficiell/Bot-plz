// Récompenses de la boutique : parrainage, points de fidélité, reçu PDF et rappel de panier abandonné.
const { data, save } = require('./db');
const { text, sep, v2 } = require('./ui');

const DAY = 24 * 60 * 60 * 1000;
const REFERRAL_DAYS = 7; // jours offerts au parrain et au filleul
const POINTS_PER_EURO = 1;
const POINTS_FOR_MONTH = 30; // points à échanger contre un mois

const box = () => (data.rewards ??= { users: {}, codes: {} });
const user = id => (box().users[id] ??= { points: 0, pendingDays: 0, referredBy: null, rewarded: false });

// Le code de parrainage d'un membre : court, stable, sans révéler son identifiant.
function codeOf(id) {
  const b = box();
  const found = Object.entries(b.codes).find(([, v]) => v === id);
  if (found) return found[0];
  let c;
  do { c = 'GLOW-' + Math.random().toString(36).slice(2, 7).toUpperCase(); } while (b.codes[c]);
  b.codes[c] = id;
  save();
  return c;
}

const hasBought = id => data.orders.some(o => o.userId === id && o.status === 'accepted');

/** Utiliser le code d'un parrain. Renvoie un message d'erreur, ou null si c'est bon. */
function useCode(id, raw) {
  const code = String(raw || '').trim().toUpperCase();
  const owner = box().codes[code];
  if (!owner) return 'Ce code de parrainage n’existe pas.';
  if (owner === id) return 'Tu ne peux pas utiliser ton propre code.';
  const u = user(id);
  if (u.referredBy) return 'Tu as déjà utilisé un code de parrainage.';
  if (hasBought(id)) return 'Le parrainage est réservé aux personnes qui n’ont encore rien acheté.';
  u.referredBy = owner;
  save();
  return null;
}

// Ajoute des jours à l'abonnement actif qui finit le plus tard, sinon les garde pour le prochain achat.
function giveDays(id, days) {
  const subs = data.subs.filter(s => s.ownerId === id && !s.expired && s.expiresAt > Date.now());
  const s = subs.sort((a, b) => b.expiresAt - a.expiresAt)[0];
  if (s) { s.expiresAt += days * DAY; s.reminded3 = false; s.reminded1 = false; save(); return s; }
  user(id).pendingDays += days;
  save();
  return null;
}

/** Après un paiement accepté. Renvoie les messages à envoyer : [{ to, text }]. */
function afterOrder(order, granted) {
  const out = [];
  const u = user(order.userId);
  // Jours gardés en attente : ils vont sur le premier bot de la commande.
  if (u.pendingDays > 0 && granted[0]) {
    granted[0].sub.expiresAt += u.pendingDays * DAY;
    out.push({ to: order.userId, text: `🎁 ${u.pendingDays} jours offerts ajoutés à **${granted[0].sub.product}** n°${granted[0].sub.id}.` });
    u.pendingDays = 0;
  }
  const pts = Math.floor(Number(order.total || 0) * POINTS_PER_EURO);
  if (pts > 0) {
    u.points += pts;
    out.push({ to: order.userId, text: `⭐ +${pts} points de fidélité (total : ${u.points}). Échange ${POINTS_FOR_MONTH} points contre un mois avec \`/fidelite\`.` });
  }
  if (u.referredBy && !u.rewarded) {
    u.rewarded = true;
    giveDays(order.userId, REFERRAL_DAYS);
    giveDays(u.referredBy, REFERRAL_DAYS);
    out.push({ to: order.userId, text: `🤝 Parrainage : ${REFERRAL_DAYS} jours offerts sur ton bot.` });
    out.push({ to: u.referredBy, text: `🤝 Une personne que tu as parrainée vient d’acheter : ${REFERRAL_DAYS} jours offerts sur ton bot !` });
  }
  save();
  return out;
}

/** Échanger des points contre un mois sur un bot. */
function redeem(id, subId) {
  const u = user(id);
  if (u.points < POINTS_FOR_MONTH) return { error: `Il te faut ${POINTS_FOR_MONTH} points, tu en as ${u.points}.` };
  const s = data.subs.find(x => x.id === subId && x.ownerId === id);
  if (!s) return { error: 'Ce bot n’est pas à toi.' };
  const d = new Date(Math.max(Date.now(), s.expiresAt));
  d.setMonth(d.getMonth() + 1);
  s.expiresAt = d.getTime();
  s.expired = false; s.reminded3 = false; s.reminded1 = false;
  u.points -= POINTS_FOR_MONTH;
  save();
  return { sub: s, left: u.points };
}

// ---------------------------------------------------------------- reçu PDF (fait à la main, sans dépendance)

const latin = t => String(t).normalize('NFC').replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"').replace(/€/g, 'EUR').replace(/[^\x20-\xff]/g, '?');
const esc = t => latin(t).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function receipt(order, granted, brand = 'Glow Bots') {
  const date = new Date(order.acceptedAt || Date.now()).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  const lines = [
    [20, `${brand} - Reçu`], [11, `Commande ${order.id} - ${date}`], [11, ''],
    ...order.items.map(it => [11, `${it.renewSubId ? 'Renouvellement' : `${it.qty || 1} x`} ${it.product} - ${it.months} mois`]),
    [11, ''],
    ...(order.coupon ? [[11, `Code promo : ${order.coupon}`]] : []),
    [14, `Total payé : ${Number(order.total || 0).toFixed(2)} EUR`], [11, ''],
    ...granted.map(g => [10, `${g.sub.product} n°${g.sub.id} - expire le ${new Date(g.sub.expiresAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}`]),
    [11, ''], [9, 'Merci pour ton achat ! Ce reçu ne remplace pas une facture.']
  ];
  let y = 790, body = 'BT\n';
  for (const [size, t] of lines) { body += `/F1 ${size} Tf 1 0 0 1 56 ${y} Tm (${esc(t)}) Tj\n`; y -= size + 10; }
  body += 'ET';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  ];
  let pdf = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

// ---------------------------------------------------------------- panier abandonné

const ABANDON_AFTER = 3 * 60 * 60 * 1000; // 3 h sans toucher au panier

function startCartReminders(client, sessions) {
  setInterval(async () => {
    const now = Date.now();
    for (const [id, s] of sessions) {
      if (!s.cart?.length || !s.touched || s.reminded || now - s.touched < ABANDON_AFTER) continue;
      s.reminded = true;
      if (data.orders.some(o => o.userId === id && (o.createdAt || 0) >= s.touched)) continue;
      const n = s.cart.reduce((a, x) => a + (x.qty || 1), 0);
      try {
        const u = client.users.cache.get(id) ?? await client.users.fetch(id);
        await u.send(v2([text('## Ton panier t’attend'), sep(), text(`Tu as laissé ${n} bot${n > 1 ? 's' : ''} dans ton panier. Refais \`/buybot\` quand tu veux.`)]));
      } catch {}
    }
  }, 15 * 60 * 1000).unref?.();
}

// Enquête de satisfaction : un MP, 7 jours après l'achat d'un bot (pas pour un essai).
function startSurvey(client) {
  setInterval(async () => {
    const now = Date.now(), week = 7 * DAY;
    for (const s of data.subs) {
      if (s.surveyed || s.trial || !s.createdAt || now - s.createdAt < week || now - s.createdAt > week + 3 * DAY) continue;
      s.surveyed = true;
      save();
      try {
        const u = client.users.cache.get(s.ownerId) ?? await client.users.fetch(s.ownerId);
        await u.send(v2([text('## Ton avis compte'), sep(), text(`Ça fait une semaine que tu as **${s.product}**. Tout se passe bien ? Dis-nous ce que tu en penses avec \`/avis\`, et si quelque chose ne va pas, ouvre un ticket avec \`/ticket\`.`)]));
      } catch {}
    }
  }, 60 * 60 * 1000).unref?.();
}

module.exports = { startSurvey, codeOf, useCode, afterOrder, redeem, receipt, startCartReminders, user, REFERRAL_DAYS, POINTS_FOR_MONTH };
