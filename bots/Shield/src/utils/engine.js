const db = require('./db');
const MODS = require('../settings/modules');
const { rank } = require('./perms');
const { sendLog } = require('./punish');
const history = require('./history');
const { sanctionLabel } = require('./ui');

const buckets = new Map();
const punishedAt = new Map();
const charsRes = new Map();
const charsRegex = (n) => {
  let re = charsRes.get(n);
  if (!re) { re = new RegExp(`(.)\\1{${n - 1},}`, 'su'); charsRes.set(n, re); }
  return re;
};
const LINK_RE = /(https?:\/\/\S+|discord\.gg\/\S+|discord\.com\/invite\/\S+)/gi;

function push(key, entry, windowMs) {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((x) => now - x.t < windowMs);
  arr.push({ t: now, ...entry });
  buckets.set(key, arr);
  return arr;
}
const reset = (key) => buckets.delete(key);

setInterval(() => {
  const now = Date.now();
  for (const [k, a] of buckets) if (!a.length || now - a[a.length - 1].t > 120000) buckets.delete(k);
  for (const [k, t] of punishedAt) if (now - t > 60000) punishedAt.delete(k);
}, 60000).unref();

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// Paires de lettres d'un texte, gardées un moment : un même message est comparé à tous les suivants.
const gramsOf = new Map();
function grams(s) {
  let m = gramsOf.get(s);
  if (!m) {
    m = new Map();
    for (let i = 0; i < s.length - 1; i++) { const x = s.slice(i, i + 2); m.set(x, (m.get(x) || 0) + 1); }
    if (gramsOf.size > 500) gramsOf.clear();
    gramsOf.set(s, m);
  }
  return m;
}

function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  // Longueurs trop différentes : même avec tout en commun, on resterait sous 0,8.
  if (Math.min(a.length, b.length) - 1 < 0.6 * (Math.max(a.length, b.length) - 1)) return 0;
  const A = grams(a), B = grams(b);
  let inter = 0;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) || 0);
  return (2 * inter) / (a.length + b.length - 2);
}

async function onMessage(message) {
  if (!message.guild || message.author.bot || !message.member) return;
  const member = message.member;
  if (rank(member) >= 2) return;

  const g = db.guild(message.guild.id);
  const wl = g.whitelist[member.id] || [];
  if (wl.includes('all')) return;
  // Salons et rôles laissés tranquilles (site).
  const calm = message.client.panelConf?.(message.guild.id)?.sh;
  if (calm?.channels?.some((id) => id === message.channelId || id === message.channel?.parentId)) return;
  if (calm?.roles?.some((id) => member.roles.cache.has(id))) return;

  const gid = message.guild.id, uid = member.id;
  const content = norm(message.content || '');
  const on = (id) => g.modules[id].enabled && !wl.includes(id);
  const win = (m) => (m.seconds || 60) * 1000;
  const hits = [];
  let m, key, a;

  if (on('flood')) {
    m = g.modules.flood; key = `${gid}:${uid}:flood`;
    a = push(key, {}, win(m));
    if (a.length >= m.count) { hits.push(['flood', `${a.length} messages en ${m.seconds}s`]); reset(key); }
  }
  if (on('identical') && content) {
    m = g.modules.identical; key = `${gid}:${uid}:identical`;
    a = push(key, { c: content }, win(m));
    const n = a.filter((x) => x.c === content).length;
    if (n >= m.count) { hits.push(['identical', `Même message ${n} fois en ${m.seconds}s`]); reset(key); }
  }
  if (on('similar') && content.length >= 6) {
    m = g.modules.similar; key = `${gid}:${uid}:similar`;
    a = push(key, { c: content }, win(m));
    const n = a.filter((x) => dice(x.c, content) >= 0.8).length;
    if (n >= m.count) { hits.push(['similar', `${n} messages similaires en ${m.seconds}s`]); reset(key); }
  }
  if (on('chars')) {
    m = g.modules.chars;
    const n = Math.max(2, m.count);
    if (charsRegex(n).test(message.content || '')) hits.push(['chars', `Caractère répété ${n}+ fois`]);
  }
  if (on('mentions')) {
    m = g.modules.mentions;
    const n = message.mentions.users.size + message.mentions.roles.size + (message.mentions.everyone ? 1 : 0);
    if (n > 0) {
      key = `${gid}:${uid}:mentions`;
      a = push(key, { n }, win(m));
      const total = a.reduce((s, x) => s + x.n, 0);
      if (total >= m.count) { hits.push(['mentions', `${total} mentions en ${m.seconds}s`]); reset(key); }
    }
  }
  if (on('links')) {
    m = g.modules.links;
    const n = (message.content.match(LINK_RE) || []).length;
    if (n > 0) {
      key = `${gid}:${uid}:links`;
      a = push(key, { n }, win(m));
      const total = a.reduce((s, x) => s + x.n, 0);
      if (total >= m.count) { hits.push(['links', `${total} liens en ${m.seconds}s`]); reset(key); }
    }
  }
  if (on('multichannel')) {
    m = g.modules.multichannel; key = `${gid}:${uid}:multi`;
    a = push(key, { ch: message.channelId }, win(m));
    const n = new Set(a.map((x) => x.ch)).size;
    if (n >= m.count) { hits.push(['multichannel', `Messages dans ${n} salons en ${m.seconds}s`]); reset(key); }
  }
  if (on('coordinated') && content.length >= 4) {
    m = g.modules.coordinated; key = `${gid}:coord:${content}`;
    a = push(key, { u: uid }, win(m));
    const n = new Set(a.map((x) => x.u)).size;
    if (n >= m.count) { hits.push(['coordinated', `Même message par ${n} comptes en ${m.seconds}s`]); reset(key); }
  }
  if (on('raidtext') && member.joinedTimestamp && Date.now() - member.joinedTimestamp < 10 * 60000) {
    m = g.modules.raidtext; key = `${gid}:raid`;
    a = push(key, { u: uid }, win(m));
    const users = new Set(a.map((x) => x.u)).size;
    if (a.length >= m.count && users >= 2) { hits.push(['raidtext', `${a.length} messages de ${users} comptes récents en ${m.seconds}s`]); reset(key); }
  }

  for (const [id, detail] of hits) {
    const mod = MODS[id];
    const p = g.modules[id].punishment;
    const sig = push(`${gid}:${uid}:sig`, { id }, 60000);
    const concordant = sig.some((s) => s.id !== id);
    const canPunish = (mod.solo || concordant) && p.type !== 'none';

    const base = [`**Membre :** <@${uid}> (${uid})`, `**Module :** ${mod.label}`, `**Détail :** ${detail}`, `**Salon :** <#${message.channelId}>`];

    if (!canPunish) {
      const why = p.type === 'none' ? 'Aucune sanction définie pour ce module' : 'Signal isolé, trace et alerte seulement';
      await sendLog(message.guild, { title: `Alerte · ${mod.label}`, color: 0xfaa61a, lines: [...base, `**Action :** ${why}`] });
      continue;
    }

    const pk = `${gid}:${uid}`;
    if (punishedAt.has(pk) && Date.now() - punishedAt.get(pk) < 15000) continue;
    punishedAt.set(pk, Date.now());

    message.delete().catch(() => {});
    const { result, id: entryId } = await history.punish(member, p, `Shield · ${mod.label} · ${detail}`, { module: id, detail, channel: message.channelId });
    // Sanction posée : le log porte un bouton pour l'annuler en cas d'erreur.
    if (entryId) await sendLog(message.guild, { message: require('../commands/historique').log(history.find(gid, entryId)) });
    else await sendLog(message.guild, { title: `Sanction · ${mod.label}`, lines: [...base, `**Sanction :** ${result || sanctionLabel(p)}`] });
  }
}

module.exports = { onMessage };
