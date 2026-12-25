'use strict';

// Page « Ventes » (owners) : calculée à partir des commandes acceptées dans la boutique du manager.
// Un bot donné avec /add bot, /drop ou /calendrier n'est pas une vente.
const { data } = require('./db');
const S = require('./shop');
const config = require('../config');

const ZONE = 'Europe/Paris';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = t => dayFmt.format(new Date(t));
const cents = n => Math.round((Number(n) || 0) * 100) / 100;
// Les commandes acceptées avant l'arrivée de cette page n'ont que leur date de création.
const paidAt = o => Number(o.acceptedAt || o.createdAt) || 0;

function lastDays(n) {
  const noon = Date.parse(`${dayOf(Date.now())}T12:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(noon - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
}
function lastMonths(n) {
  const [y, m] = dayOf(Date.now()).split('-').map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - n + i, 1)).toISOString().slice(0, 7));
}

function payload(knownUser) {
  const orders = Array.isArray(data.orders) ? data.orders : [];
  // Seuls les vrais clients comptent : on exclut les commandes des owners (achats de test).
  const owners = new Set((config.ownerIds || []).map(String));
  const paid = orders.filter(o => o.status === 'accepted' && !owners.has(String(o.userId))).sort((a, b) => paidAt(b) - paidAt(a));
  const sum = list => cents(list.reduce((n, o) => n + (Number(o.total) || 0), 0));
  const group = key => {
    const m = new Map();
    for (const o of paid) { const k = key(o); const g = m.get(k) || { total: 0, orders: 0 }; g.total += Number(o.total) || 0; g.orders++; m.set(k, g); }
    return m;
  };
  const byDay = group(o => dayOf(paidAt(o)));
  const byMonth = group(o => dayOf(paidAt(o)).slice(0, 7));
  const row = (map, date) => ({ date, total: cents(map.get(date)?.total), orders: map.get(date)?.orders || 0 });
  const days = lastDays(30).map(d => row(byDay, d));
  const months = lastMonths(12).map(d => row(byMonth, d));

  // Le total payé (réduction comprise) est partagé entre les articles selon leur prix.
  const products = new Map();
  for (const o of paid) {
    const items = o.items || [];
    const price = i => Math.max(0, S.price(i.product, i.months) * (i.qty || 1));
    const base = items.reduce((n, i) => n + price(i), 0);
    const count = items.reduce((n, i) => n + (i.qty || 1), 0) || 1;
    for (const i of items) {
      const p = products.get(i.product) || { product: i.product, sold: 0, renewed: 0, total: 0 };
      p[i.renewSubId ? 'renewed' : 'sold'] += i.qty || 1;
      p.total += (Number(o.total) || 0) * (base ? price(i) / base : (i.qty || 1) / count);
      products.set(i.product, p);
    }
  }
  const view = o => {
    const u = knownUser(o.userId);
    return {
      id: o.id, at: o.status === 'accepted' ? paidAt(o) : o.createdAt, total: cents(o.total), coupon: o.coupon || null, method: S.methodLabel(o.method), renew: o.kind === 'renew', status: o.status,
      user: { id: String(o.userId), name: u ? (u.globalName || u.username || String(o.userId)) : String(o.userId), avatar: u?.avatar || null },
      items: (o.items || []).map(i => ({ product: i.product, label: S.durLabel(i.months), qty: i.qty || 1 })),
    };
  };
  const waiting = orders.filter(o => ['awaiting_payment', 'awaiting_proof', 'proof_sent'].includes(o.status)).reverse();
  return {
    total: sum(paid), orders: paid.length, clients: new Set(paid.map(o => String(o.userId))).size,
    today: days[days.length - 1], month: months[11], lastMonth: months[10],
    days, months,
    products: [...products.values()].map(p => ({ ...p, total: cents(p.total) })).sort((a, b) => b.total - a.total || b.sold - a.sold),
    waiting: { count: waiting.length, total: sum(waiting), list: waiting.slice(0, 20).map(view) },
    recent: paid.slice(0, 20).map(view),
  };
}

module.exports = { payload };
