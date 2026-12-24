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

// ---------- durées libres ----------
const UNITS = [
  { re: /^(min|mn|minutes?)$/, ms: 60 * 1000, one: 'minute', many: 'minutes' },
  { re: /^(h|hr?s?|heures?)$/, ms: 3600 * 1000, one: 'heure', many: 'heures' },
  { re: /^(j|d|jours?|days?)$/, ms: DAY, one: 'jour', many: 'jours' },
  { re: /^(s|sem|semaines?|w|weeks?)$/, ms: 7 * DAY, one: 'semaine', many: 'semaines' },
  { re: /^(m|mo|mois|months?)$/, months: 1, one: 'mois', many: 'mois' },
  { re: /^(a|ans?|y|years?)$/, months: 12, one: 'an', many: 'ans' },
];
const MIN_MS = 10 * 60 * 1000;
const MAX_MS = 5 * 365 * DAY;

// "1h", "30min", "2j", "1 semaine", "3 mois", "1an" → { ms } ou { months }, avec un libellé ; null si illisible.
function parseDuration(raw) {
  const m = String(raw || '').trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*([a-zé]+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const u = UNITS.find(x => x.re.test(m[2]));
  if (!u || !(n > 0)) return null;
  const label = `${String(n).replace('.', ',')} ${n >= 2 ? u.many : u.one}`;
  if (u.months) {
    if (!Number.isInteger(n) || n * u.months > 60) return null;
    return { months: n * u.months, label };
  }
  const ms = Math.round(n * u.ms);
  if (ms < MIN_MS || ms > MAX_MS) return null;
  return { ms, label };
}

const DURATION_HINTS = ['1h', '6h', '12h', '1j', '2j', '3j', '7j', '2 semaines', '1 mois', '3 mois', '6 mois', '1 an'];
// Suggestions pour une option « temps » : ce qui est tapé (si lisible) puis les durées courantes.
function durationChoices(typed) {
  const q = String(typed || '').trim().toLowerCase();
  const out = [];
  const p = parseDuration(q);
  if (p) out.push({ name: p.label, value: q });
  for (const h of DURATION_HINTS) if (!q || h.startsWith(q.replace(/\s+/g, ' ')) || h.replace(' ', '').startsWith(q.replace(/\s+/g, ''))) out.push({ name: parseDuration(h).label, value: h });
  return out.filter((x, k, a) => a.findIndex(y => y.name === x.name) === k).slice(0, 25);
}

const expiryFrom = (dur, from = Date.now()) => {
  if (dur.months) { const d = new Date(from); d.setMonth(d.getMonth() + dur.months); return d.getTime(); }
  return from + dur.ms;
};

// Donne un bot pour une durée libre ({ ms } ou { months }). Renvoie l'abonnement créé.
function grantBot(userId, product, dur, source) {
  const expiresAt = expiryFrom(dur);
  const left = expiresAt - Date.now();
  const s = {
    id: data.counter++, orderId: source === 'add' ? S.orderId() : `${source}-${newId()}`, ownerId: userId, product,
    expiresAt, token: null, name: null, appId: null, code: genCode(),
    status: runner.metaOf(product).defaultStatus ?? { type: 'Playing', text: '', presence: 'online' },
    expired: false, createdAt: Date.now(), ...(source === 'add' ? {} : { gift: source }),
    // Un bot court ne doit pas recevoir tout de suite les rappels « moins de 7 jours » / « moins de 24 h ».
    reminded3: left <= 7 * DAY,
    reminded1: left <= DAY
  };
  data.subs.push(s);
  save();
  return s;
}

// Anciens calendriers/drops : champs days / months ; nouveaux : dur { ms|months, label }.
const durOf = g => g.dur || (g.months ? { months: g.months, label: S.durLabel(g.months) } : { ms: (g.days || 0) * DAY, label: `${g.days} jour${g.days > 1 ? 's' : ''}` });
const durationText = g => durOf(g).label;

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

function createCalendar({ channelId, product, dur, endsAt, message, by }) {
  const c = { id: newId(), channelId, messageId: null, product, dur, endsAt, message: message || '', dayLabel: parisDayLabel(), claimed: [], createdBy: by, createdAt: Date.now() };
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
  const sub = grantBot(userId, c.product, durOf(c), `calendrier-${c.id}`);
  return { ok: true, sub, cal: c };
}

// ---------- drops ----------
const DEFAULT_DROP_TITLE = 'Drop surprise';
const DEFAULT_DROP_TEXT = 'Un cadeau vient de tomber ! Le premier qui clique sur le bouton le remporte. Bonne chance à tous 🍀';

function dropView(d) {
  const done = Boolean(d.winnerId);
  const btn = new ButtonBuilder().setCustomId(`gift_drop:${d.id}`).setStyle(done ? ButtonStyle.Secondary : ButtonStyle.Primary)
    .setLabel(done ? 'Déjà récupéré' : 'Récupérer').setEmoji('🎁').setDisabled(done);
  return v2([
    !done && d.pingRoleId ? text(`<@&${d.pingRoleId}>`) : null,
    text(`## 🎁 ${d.title || DEFAULT_DROP_TITLE}`),
    sep(),
    text(`${d.message || DEFAULT_DROP_TEXT}\n\n**À gagner :** ${dropPrize(d)}`),
    done
      ? text(`🏆 Gagné par <@${d.winnerId}> <t:${ts(d.wonAt)}:R>.`)
      : text('-# Un seul gagnant. Sois rapide !'),
    row(btn)
  ]);
}

const dropPrize = d => d.product ? `un bot **${d.product}** pendant **${durationText(d)}**${d.prize ? ` + ${d.prize}` : ''}` : `**${d.prize}**`;

function createDrop({ channelId, product, dur, prize, title, message, pingRoleId, by }) {
  const d = { id: newId(), channelId, messageId: null, product: product || null, dur: product ? dur : null, prize: prize || '', pingRoleId: pingRoleId || null, title: title || '', message: message || '', winnerId: null, wonAt: null, subId: null, createdBy: by, createdAt: Date.now() };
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
  if (d.product) { sub = grantBot(userId, d.product, durOf(d), `drop-${d.id}`); d.subId = sub.id; }
  save();
  return { ok: true, sub, drop: d };
}

// ---------- rôle ping des drops ----------
const DROP_ROLE_NAME = 'Drops';
async function ensureDropRole(guild) {
  const st = state();
  st.dropRoles ??= {};
  let role = st.dropRoles[guild.id] && (guild.roles.cache.get(st.dropRoles[guild.id]) || await guild.roles.fetch(st.dropRoles[guild.id]).catch(() => null));
  if (!role) {
    role = await guild.roles.create({ name: DROP_ROLE_NAME, mentionable: true, permissions: [], reason: 'Rôle ping des drops' });
    st.dropRoles[guild.id] = role.id;
    save();
  }
  return role;
}
const dropRoleId = guildId => state().dropRoles?.[guildId] || null;

function dropRoleView(roleId) {
  return v2([
    text('## 🔔 Notifications des drops'),
    sep(),
    text(`Clique sur le bouton pour recevoir le rôle <@&${roleId}> et être pingé à chaque drop.\nClique encore pour le retirer.`),
    row(new ButtonBuilder().setCustomId('gift_droprole').setStyle(ButtonStyle.Primary).setLabel('Être pingé aux drops').setEmoji('🔔'))
  ]);
}

module.exports = {
  parseDuration, durationChoices, durOf, expiryFrom, DEFAULT_DROP_TITLE, DEFAULT_DROP_TEXT, ensureDropRole, dropRoleId, dropRoleView, NOT_GIFTABLE, giftProducts, state, grantBot, durationText, endOfParisDay, parisDayLabel, calendarView, createCalendar, claimCalendar, dropView, dropPrize, createDrop, claimDrop
};
