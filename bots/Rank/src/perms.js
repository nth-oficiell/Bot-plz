// Lit les rôles d'un serveur pour /setup : lesquels sont des « Perm » (Perm 1, Perm II, Perm ||…), et quels rangs du staff vont avec chacune.
// Rien n'est modifié ici. Dans l'ordre : ce qui a été corrigé à la main, ce qui est déjà réglé, les rôles que portent les membres,
// la place dans la liste des rôles (souvent juste en dessous de la Perm), et l'avis de l'IA (setup.js) là où la place ne dit rien.
const { PermissionFlagsBits: P } = require('discord.js');
const store = require('./store');

const MAX_LEVEL = 15;
const POWER = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageMessages, P.MuteMembers, P.MoveMembers];

// ---------- Lire un nom ----------
// « 𝐏𝐞𝐫𝐦 ② », « ᴘᴇʀᴍ Ⅱ » et « ・Perm ||・ » se lisent pareil. Les barres restent : beaucoup s'en servent comme chiffres romains.
const pairs = (from, to) => [...from].map((c, n) => [c, [...to][n]]);
const SWAP = Object.fromEntries([
  ...pairs('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ', 'abcdefghijklmnopqrstuvwyz'), ...pairs('рρеєεмμіιӏгяаαсоοтτхνвнкуѕ', 'ppeeemmiiirraacoottxvbhkys'),
  ...pairs('❶❷❸❹❺❻❼❽❾➀➁➂➃➄➅➆➇➈➊➋➌➍➎➏➐➑➒', '123456789123456789123456789'), ...pairs('¦∣│┃❘❙❚︱丨ㅣ⎮⏐ǀꟾ', '||||||||||||||'), ...[...'‖∥║ǁ'].map(c => [c, '||']),
]);
const plain = s => [...String(s || '').normalize('NFKD').toLowerCase()].map(c => SWAP[c] ?? c).join('').replace(/[\p{M}\p{Cf}]/gu, '');
const words = s => plain(s).replace(/[^a-z0-9]+/g, ' ').trim();

// « iv », « |v », « ||| » : 4, 4 et 3. Zéro si ce n'est pas un chiffre romain.
function roman(t) {
  const m = /^(x?)(ix|iv|v?i{0,4})$/.exec(t.replace(/[l|]/g, 'i'));
  return t && m ? (m[1] ? 10 : 0) + ({ ix: 9, iv: 4 }[m[2]] ?? (m[2][0] === 'v' ? 4 : 0) + m[2].length) : 0;
}
const WORD = /(?<![a-z])p[^a-z0-9|]{0,2}e[^a-z0-9|]{0,2}r[^a-z0-9|]{0,2}m(?:issions?|s)?(?=[^a-z]|$|[ivxl]+(?![a-z]))/;
const NUMBER = /^[^a-z0-9]*(?:(?:n|no|num|numero|niv|niveau|lv|lvl|level|rang|grade)[^a-z0-9]*)?(\d{1,2})(?!\d)/;
// Le niveau d'un rôle Perm. `sure` : faux pour « Perm | Gif », où la barre est peut-être un simple trait. n = 0 : une Perm sans numéro. null : pas une Perm.
function level(name) {
  const s = plain(name), w = WORD.exec(s);
  if (!w) return null;
  const after = s.slice(w.index + w[0].length), before = /(?:^|[^a-z0-9])(\d{1,2}|[ivx]+)[^a-z0-9]*$/.exec(s.slice(0, w.index)), ok = n => n > 0 && n <= MAX_LEVEL;
  const num = NUMBER.exec(after), rom = /^[^a-z0-9|]*([ivxl|]+)(?![a-z0-9])/.exec(after);
  if (num) return ok(+num[1]) ? { n: +num[1], sure: true } : null;
  if (rom && ok(roman(rom[1]))) return { n: roman(rom[1]), sure: rom[1] !== '|' || !/[a-z0-9]/.test(after.slice(rom[0].length)) };
  const n = before && (/\d/.test(before[1]) ? +before[1] : roman(before[1]));
  return n && ok(n) ? { n, sure: true } : { n: 0, sure: false };
}

// Ce qu'un nom de rôle raconte : 'staff' (un poste), 'gone' (ancien, absent, notif : jamais un rang), 'other' (membres, couleurs…) ou rien de clair.
const GONE = /\b(anciens?|anciennes?|ex|retraites?|absen\w*|conges?|mutes?|muet\w*|prison\w*|jail|bl|black ?list\w*|derank\w*|notifs?|notifications?|pings?|mentions?|acces)\b/;
const STAFF = /\b(staff|equipe|modos?|modera\w*|mods?|helpers?|support|assistan\w*|admins?|administra\w*|gerant\w*|co ?gerant\w*|manager\w*|gestion\w*|responsables?|respo?|direct\w*|fonda\w*|co ?fonda\w*|founder|owners?|co ?owners?|couronne|proprio|proprietaire|animat\w*|recrut\w*|guides?|gardiens?|securite|chefs?|leaders?|supervis\w*|coordinat\w*|stagiaires?|developpeu\w*|devs?|technicien\w*|haut ?grade\w*)\b/;
const TOP = /\b(fonda\w*|co ?fonda\w*|founder|owners?|co ?owners?|couronne|proprio|proprietaire|creat\w*)\b/;
const OTHER = /\b(membres?|members?|communaute|citoyens?|habitants?|visiteurs?|invites?|nouveaux?|nouvelles?|arrivants?|verifie\w*|unverified|vips?|boost\w*|nitro|donat\w*|soutien\w*|partenair\w*|partners?|bots?|robots?|couleurs?|colou?rs?|rouge|bleu|vert|jaune|rose|violet|orange|noir|blanc|gris|cyan|turquoise|marron|beige|annonces?|giveaways?|news|sondages?|niveaux?|niv|lvl|levels?|xp|garcons?|filles?|hommes?|femmes?|genre|majeur\w*|mineur\w*|\d+ ans|celibataire|couple|warn\w*|amis?|potes?|famille|gifs?|images?|photos?|streams?|streame\w*|embeds?|joueurs?|gamers?|clients?|acheteurs?|event)\b/;
const COMMON = /^(les? |la |l )?(membres? (du |de l )?)?(staff|equipe|staff team|equipe (du )?staff|team staff)$/;
function kind(name) {
  const w = words(name);
  if (GONE.test(w)) return 'gone';
  return STAFF.test(w) ? 'staff' : level(name) ? 'gone' : OTHER.test(w) ? 'other' : '';
}
// « ━━━━━ », « ▬▬ Couleurs ▬▬ » : un trait qui sépare deux parties de la liste.
const DASH = '[─━═▬⎯—–―=_~•·.・⸺⸻┈┉┄┅╌╍⋯*-]', LINE = new RegExp(`(${DASH})\\1\\1|^(${DASH})\\2.*(${DASH})\\3$`, 'u');
const isLine = name => { const s = plain(name).replace(/\s+/g, ''); return LINE.test(s) || (s.length > 0 && !/[\p{L}\p{N}|\p{Extended_Pictographic}]/u.test(s)); };

// ---------- Les rôles Perm ----------
function findPerms(all, { ai, fix }) {
  const read = new Map(all.map(r => [r.id, level(r.name)])), num = r => read.get(r.id)?.n || 0;
  let list;
  if (fix.perms) list = all.filter(r => fix.perms.includes(r.id));
  else {
    const sure = all.filter(r => num(r) && read.get(r.id).sure), maybe = all.filter(r => num(r) && !read.get(r.id).sure);
    // « Perm | Modo » vaut 1 seulement s'il y a aussi une Perm 2, et pas déjà une Perm 1.
    if (maybe.length === 1 && sure.some(r => num(r) === 2) && !sure.some(r => num(r) === 1)) sure.push(maybe[0]);
    const named = all.filter(r => read.get(r.id)?.n === 0 && STAFF.test(words(r.name))); // « Perm Admin », « Perm Modo »
    const short = all.map(r => [r, /^[^a-z0-9]*p[^a-z0-9]{0,2}(\d{1,2})[^a-z0-9]*$/.exec(plain(r.name))]).filter(([, m]) => m && +m[1] > 0 && +m[1] <= MAX_LEVEL); // « P1 », « P2 »
    const got = new Set((sure.length + named.length > 1 ? [...sure, ...named] : sure).map(r => r.id));
    if (!got.size && short.length > 1) for (const [r, m] of short) { got.add(r.id); read.set(r.id, { n: +m[1], sure: true }); }
    for (const [id, n] of ai?.perms || []) if (!isLine(all.find(r => r.id === id)?.name) || read.get(id)) { got.add(id); if (!num({ id })) read.set(id, { n: n || 0, sure: true }); }
    list = all.filter(r => got.has(r.id));
  }
  // Du plus haut au plus bas : comme sur le serveur si les numéros se suivent (dans un sens ou dans l'autre), sinon par numéro.
  const ns = list.map(num), sorted = f => ns.every((n, k) => !k || f(ns[k - 1], n));
  if (ns.every(Boolean) && !sorted((a, b) => a >= b) && !sorted((a, b) => a <= b)) list = [...list].sort((a, b) => num(b) - num(a));
  return list.map(r => ({ id: r.id, name: r.name, n: num(r) }));
}

// ---------- Les rangs de chaque Perm ----------
// `ai` : { perms: [[rôle, niveau]], ranks: [[rang, Perm ou null]], base: [rôles] }. `fix` : { perms: [rôles] ou null, ranks: { <Perm>: [rangs] } }.
// Renvoie { rows: [{ id, name, n, ranks }] de la Perm la plus basse à la plus haute, rangs compris, base, loose, cumul, by }.
function scan(guild, { ai = null, fix = {} } = {}) {
  const all = [...guild.roles.cache.values()].filter(r => r.id !== guild.id && !r.managed).sort((a, b) => b.position - a.position);
  const perms = findPerms(all, { ai, fix }), order = new Map(perms.map((p, k) => [p.id, k])), cats = store.get(guild.id).cats;
  const people = [...guild.members.cache.values()].filter(m => !m.user.bot).map(m => m._roles || [...m.roles.cache.keys()]);
  const topPerm = ids => ids.filter(id => order.has(id)).sort((a, b) => order.get(a) - order.get(b))[0] || null;

  // Qui porte quoi. Un rôle porté surtout par des gens sans aucune Perm n'est pas un rang du staff.
  const held = new Map(), staffed = people.map(ids => [ids, topPerm(ids)]), staff = staffed.filter(([, p]) => p);
  for (const [ids, p] of staffed) for (const id of ids) { const h = held.get(id) || { n: 0, perm: 0, tops: new Set() }; h.n++; if (p) { h.perm++; h.tops.add(p); } held.set(id, h); }
  const info = new Map(all.map(r => {
    const h = held.get(r.id) || { n: 0, perm: 0, tops: new Set() }, k = kind(r.name), line = isLine(r.name), power = r.permissions.any(POWER);
    const common = !line && (COMMON.test(words(r.name)) || ai?.base?.includes(r.id) || (k === '' && staff.length >= 4 && h.tops.size > 1 && h.perm >= staff.length * 0.8));
    const crowd = staff.length > 2 && h.n > 2 && h.perm < h.n * 0.3;
    return [r.id, { k, line, common, end: k === 'other' || crowd, out: k === 'gone' || k === 'other' || crowd, staff: k === 'staff' || power || h.perm > 0 }];
  }));
  const maybe = r => { const i = info.get(r.id); return !order.has(r.id) && !i.line && !i.out && !i.common; };

  // Chaque membre du staff désigne un couple : son rang le plus haut, et sa Perm la plus haute.
  const votes = new Map(), place = new Map(all.map((r, k) => [r.id, k])), able = new Set(all.filter(maybe).map(r => r.id));
  for (const [ids, p] of staff) {
    const r = ids.filter(id => able.has(id)).sort((a, b) => place.get(a) - place.get(b))[0];
    if (r) { const v = votes.get(r) || new Map(); v.set(p, (v.get(p) || 0) + 1); votes.set(r, v); }
  }
  const vote = id => { const v = [...(votes.get(id) || [])].sort((a, b) => b[1] - a[1]), n = v.reduce((s, x) => s + x[1], 0); return n ? { p: v[0][0], sure: v[0][1] >= 2 && v[0][1] >= n * 0.6 } : null; };

  // La liste lue dans un sens : chaque Perm, puis les rôles qui la suivent. Un trait après des rangs ferme le groupe.
  function layout(list) {
    const groups = [], out = new Map(), last = list.findLast(r => order.has(r.id))?.id;
    let g = null, open = false;
    for (const r of list) {
      const i = info.get(r.id);
      if (order.has(r.id)) { if (!open || g.ranks.length) groups.push(g = { perms: [], ranks: [] }); g.perms.push(r.id); open = true; }
      else if (i.line) { if (g?.ranks.length || i.k === 'other') open = false; }
      else if (i.out) { if (i.end && g?.perms.includes(last)) open = false; } // après la dernière Perm, « Membre » ou « VIP » veut dire que le staff est fini
      else if (open && !i.common) g.ranks.push(r.id);
    }
    const end = groups.at(-1);
    if (end) { const k = end.ranks.findLastIndex(id => info.get(id).staff); end.ranks = end.ranks.slice(0, k < 0 ? 5 : k + 1); }
    for (const { perms: ps, ranks } of groups) for (const [k, id] of ranks.entries()) {
      // Plusieurs Perm à la suite : une chacune s'il y a autant de rangs, sinon la place ne dit rien.
      if (ps.length === 1 || ps.length === ranks.length) out.set(id, { p: ps[ps.length === 1 ? 0 : k], sure: ps.length === 1 });
      else out.set(id, { p: ps.length === 2 && groups.length > 1 ? ps.at(-1) : null, sure: false });
    }
    return out;
  }
  const said = new Map(ai?.ranks || []), below = layout(all), above = layout([...all].reverse());
  const score = map => [...map].reduce((s, [r, { p }]) => s + 2 * (votes.get(r)?.get(p) || 0) + (p && said.get(r) === p ? 1 : 0), 0);
  // Sans personne pour trancher : des postes du staff au-dessus de la première Perm, et aucun sous la dernière, veulent dire que la Perm est écrite sous ses rangs.
  const hint = () => {
    const a = all.findIndex(r => order.has(r.id)), z = perms.length && all.findLast(r => order.has(r.id)).id, clear = id => STAFF.test(words(guild.roles.cache.get(id).name)) && !TOP.test(words(guild.roles.cache.get(id).name));
    return all.slice(0, Math.max(0, a)).some(r => able.has(r.id) && clear(r.id)) && ![...below].some(([, x]) => x.p === z);
  };
  const up = score(above), down = score(below), spots = up > down * 1.5 || (!up && !down && hint()) ? above : below;

  const fixed = new Map(Object.entries(fix.ranks || {}).filter(([p]) => order.has(p)).flatMap(([p, ids]) => ids.map(id => [id, p])));
  const set = id => { const c = cats.find(x => x.roles.includes(id)); return c ? [...c.base, ...(c.rk[id]?.add || [])].filter(x => order.has(x)).sort((a, b) => order.get(a) - order.get(b))[0] : null; };
  const by = { membres: 0, ia: 0, place: 0 }, ranks = new Map(perms.map(p => [p.id, []])), free = id => !fix.ranks?.[id]; // une Perm corrigée à la main n'a que ce qui a été choisi
  for (const r of [...all].reverse()) {
    if (order.has(r.id)) continue;
    if (fixed.has(r.id)) { ranks.get(fixed.get(r.id)).push(r.id); continue; }
    const v = vote(r.id), spot = spots.get(r.id), know = set(r.id), ia = order.has(said.get(r.id)) ? said.get(r.id) : null;
    let p = know;
    if (!p && able.has(r.id)) {
      // L'IA a tout lu : un nom qu'elle ne prend pas pour un rang, et que rien d'autre ne soutient, est laissé de côté.
      const unlikely = ai && !said.has(r.id) && !info.get(r.id).staff;
      const pick = v?.sure ? ['membres', v.p] : unlikely ? null : spot?.sure ? ['place', spot.p] : ia ? ['ia', ia] : spot ? (v ? ['membres', v.p] : ['place', spot.p]) : null;
      if (pick?.[1]) { p = pick[1]; if (free(p)) by[pick[0]]++; }
    }
    if (p && free(p)) ranks.get(p).push(r.id);
  }
  const used = new Set([...ranks.values()].flat()), staffRoles = r => { const i = info.get(r.id); return able.has(r.id) && !used.has(r.id) && (i.k === 'staff' || said.has(r.id) || r.permissions.any(POWER)); };
  const base = all.filter(r => { const i = info.get(r.id); return i.common && !i.out && !order.has(r.id) && !used.has(r.id); }).map(r => r.id).slice(0, 5);

  // Une Perm 3 porte-t-elle aussi la Perm 2 ? Alors les Perm se cumulent sur ce serveur.
  let both = 0, total = 0;
  for (const [ids, p] of staff) { const next = perms[order.get(p) + 1]; if (next) { total++; if (ids.includes(next.id)) both++; } }
  return {
    rows: perms.map(p => ({ ...p, ranks: ranks.get(p.id) })).reverse(), base, by, cumul: total > 1 && both >= total * 0.6, count: all.length,
    loose: all.filter(r => staffRoles(r) && !base.includes(r.id)).map(r => r.id),
  };
}

module.exports = { scan, level, kind, isLine, words, TOP };
