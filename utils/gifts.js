// Cadeaux du manager : calendrier de l'Avent (/calendrier) et drops (/drop).
const { ButtonBuilder, ButtonStyle } = require('discord.js');
const { data, save, genCode } = require('./db');
const { text, sep, row, ts, v2 } = require('./ui');
const runner = require('./runner');
const S = require('./shop');

const DAY = 24 * 60 * 60 * 1000;
// Ces bots ne sont jamais offerts en cadeau.
const NOT_GIFTABLE = new Set(['Raid', 'Dmall', 'Everyone', 'Boost']);
const giftProducts = () => S.allProducts().filter(p => !NOT_GIFTABLE.has(p));

function state() {
  data.gifts ??= {};
  data.gifts.calendars ??= {};
  data.gifts.drops ??= {};
  return data.gifts;
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Donne un bot pour un nombre de jours ou de mois. Renvoie l'abonnement créé.
function grantBot(userId, product, { days = 0, months = 0 }, source) {
  let expiresAt;
  if (months) {
    const d = new Date(); d.setMonth(d.getMonth() + months); expiresAt = d.getTime();
  } else expiresAt = Date.now() + days * DAY;
  const s = {
    id: data.counter++, orderId: `${source}-${newId()}`, ownerId: userId, product,
    expiresAt, token: null, name: null, appId: null, code: genCode(),
    status: runner.metaOf(product).defaultStatus ?? { type: 'Playing', text: '', presence: 'online' },
    expired: false, createdAt: Date.now(), gift: source,
    // Un essai de quelques jours ne doit pas recevoir tout de suite le rappel « moins de 7 jours ».
    reminded3: expiresAt - Date.now() <= 7 * DAY
  };
  data.subs.push(s);
  save();
  return s;
}

const durationText = g => g.months ? S.durLabel(g.months) : `${g.days} jour${g.days > 1 ? 's' : ''}`;

// Heure de Paris : fin de la journée en cours (minuit).
function endOfParisDay(t = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const [h, m, s] = fmt.format(new Date(t)).split(':').map(Number);
  return t - ((h * 3600 + m * 60 + s) * 1000) + DAY - (t % 1000);
}

function parisDayLabel(t = Date.now()) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(new Date(t));
}

// ---------- calendrier ----------
function calendarView(c) {
  const open = Date.now() < c.endsAt;
  const btn = new ButtonBuilder().setCustomId(`gift_cal:${c.id}`).setStyle(ButtonStyle.Success)
    .setLabel(open ? 'Ouvrir mon cadeau' : 'Cadeau terminé').setEmoji('🎁').setDisabled(!open);
  return v2([
    text(`## 🎄 Calendrier de l'Avent · ${c.dayLabel}`),
    sep(),
    text(`${c.message ? `${c.message}\n\n` : ''}Cadeau du jour : **${durationText(c)} d'essai** d'un bot **${c.product}**.\nClique sur le bouton pour l'ouvrir. Un cadeau par personne.`),
    text(`-# ${open ? `Ouvert jusqu'à <t:${ts(c.endsAt)}:f> (<t:${ts(c.endsAt)}:R>)` : 'Ce cadeau est terminé.'} · ${c.claimed.length} cadeau${c.claimed.length > 1 ? 'x' : ''} ouvert${c.claimed.length > 1 ? 's' : ''}`),
    row(btn)
  ]);
}

function createCalendar({ channelId, product, days, endsAt, message, by }) {
  const c = { id: newId(), channelId, messageId: null, product, days, endsAt, message: message || '', dayLabel: parisDayLabel(), claimed: [], createdBy: by, createdAt: Date.now() };
  state().calendars[c.id] = c;
  save();
  return c;
}

// Renvoie { ok, sub } ou { ok:false, error }. Synchrone : deux clics simultanés ne peuvent pas passer.
function claimCalendar(id, userId) {
  const c = state().calendars[id];
  if (!c) return { ok: false, error: 'Ce calendrier n\'existe plus.' };
  if (Date.now() >= c.endsAt) return { ok: false, error: 'Ce cadeau est terminé.', closed: true };
  if (c.claimed.includes(userId)) return { ok: false, error: 'Tu as déjà ouvert ce cadeau.' };
  c.claimed.push(userId);
  const sub = grantBot(userId, c.product, { days: c.days }, `calendrier-${c.id}`);
  return { ok: true, sub, cal: c };
}

// ---------- drops ----------
function dropView(d) {
  const done = Boolean(d.winnerId);
  const btn = new ButtonBuilder().setCustomId(`gift_drop:${d.id}`).setStyle(done ? ButtonStyle.Secondary : ButtonStyle.Primary)
    .setLabel(done ? 'Déjà récupéré' : 'Récupérer').setEmoji('🎁').setDisabled(done);
  return v2([
    text(`## 🎁 Drop${d.title ? ` · ${d.title}` : ''}`),
    sep(),
    text(`${d.message ? `${d.message}\n\n` : ''}**À gagner :** ${dropPrize(d)}\nLe **premier** qui clique sur le bouton le remporte.`),
    done
      ? text(`🏆 Gagné par <@${d.winnerId}> <t:${ts(d.wonAt)}:R>.`)
      : text('-# Un seul gagnant. Sois rapide !'),
    row(btn)
  ]);
}

const dropPrize = d => d.product ? `un bot **${d.product}** pendant **${durationText(d)}**${d.prize ? ` + ${d.prize}` : ''}` : `**${d.prize}**`;

function createDrop({ channelId, product, days, months, prize, title, message, by }) {
  const d = { id: newId(), channelId, messageId: null, product: product || null, days: days || 0, months: months || 0, prize: prize || '', title: title || '', message: message || '', winnerId: null, wonAt: null, subId: null, createdBy: by, createdAt: Date.now() };
  state().drops[d.id] = d;
  save();
  return d;
}

function claimDrop(id, userId) {
  const d = state().drops[id];
  if (!d) return { ok: false, error: 'Ce drop n\'existe plus.' };
  if (d.winnerId) return { ok: false, error: d.winnerId === userId ? 'Tu as déjà gagné ce drop.' : 'Trop tard, quelqu\'un a été plus rapide !' };
  d.winnerId = userId;
  d.wonAt = Date.now();
  let sub = null;
  if (d.product) { sub = grantBot(userId, d.product, { days: d.days, months: d.months }, `drop-${d.id}`); d.subId = sub.id; }
  save();
  return { ok: true, sub, drop: d };
}

module.exports = { NOT_GIFTABLE, giftProducts, state, grantBot, durationText, endOfParisDay, parisDayLabel, calendarView, createCalendar, claimCalendar, dropView, dropPrize, createDrop, claimDrop };
