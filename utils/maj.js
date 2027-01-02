// Annonce des mises à jour. Après un /sync ou un redémarrage avec du nouveau code, le manager poste « UPDATE: 1.0.5 » (Fixs, Ajouts, Retraits)
// dans le salon des mises à jour, d'après les commits GitHub arrivés depuis la dernière annonce.
// Un commit peut écrire lui-même son annonce (sections « Fixs : », « Ajouts : », « Retraits : », voir CLAUDE.md). Sinon son titre sert,
// seulement s'il parle d'un bot vendu : ce salon est lu par les clients, rien de technique n'y part.
const fs = require('fs');
const path = require('path');
const { ContainerBuilder, MessageFlags, PermissionFlagsBits, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
const { text, sep, v2, v2eph } = require('./ui');
const { BLOCKED } = require('./botsettings');
// Un bot caché de la vente : aucune ligne de commit qui le nomme n'est annoncée aux clients.
const CACHE = /\btribunal\b/i;
const { brut } = require('./decor');

const FILE = path.join(__dirname, '..', 'data', 'maj.json');
const SYNC = path.join(__dirname, '..', '.github-sync.json');
const CHANNEL = '1585065921628864644', ROLE = '1582773516674269224'; // choisis par Mélanie ; réglables dans config.js et sur le site
const FIRST = '1.0.4';
// Deux mises à jour rapprochées complètent la même annonce : les clients ne sont pas mentionnés dix fois dans la soirée.
const NEAR = 3 * 60 * 60 * 1000;
const PARTS = ['fixs', 'ajouts', 'retraits'];
const MAX = 3900; // Discord refuse un message de plus de 4000 caractères

const config = () => require('../config');
const channelId = () => String(config().channels?.updates ?? CHANNEL).trim();
const roleId = () => String(config().updatesRoleId ?? ROLE).trim();

function load() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch { return {}; } }
function save(state) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(state));
  fs.renameSync(`${FILE}.tmp`, FILE);
}

// ------------------------------------------------------------------ ce que disent les commits

const flat = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Les bots vendus, les noms les plus longs d'abord (« Gestion publique » avant « Gestion »).
const products = () => [...new Set([...Object.keys(config().prices || {}), 'Gestion', 'Gestion publique', 'Ghost backup', 'OAuth2 Restore'])].filter(n => !BLOCKED.has(n)).sort((a, b) => b.length - a.length);
function botsIn(subject) {
  let s = ` ${flat(subject).replace(/[^a-z0-9]+/g, ' ')} `;
  if (/ (tous|toutes|ensemble|chaque) .*bots? | bots perso | les bots /.test(s)) return ['*'];
  const out = []; // dans l'ordre de la phrase
  for (const n of products()) { const x = ` ${flat(n)} `, at = s.indexOf(x); if (at >= 0) { out.push([at, n]); s = s.replaceAll(x, ` ${'#'.repeat(x.length - 2)} `); } }
  return out.sort((a, b) => a[0] - b[0]).map(o => o[1]);
}
const HEAD = /^\s*(fixs?|corrections?|ajouts?|nouveautes?|retraits?|suppressions?)\s*:\s*(.*)$/;
const partOf = w => (/^(fix|correction)/.test(w) ? 'fixs' : /^(retrait|suppression)/.test(w) ? 'retraits' : 'ajouts');
const empty = () => ({ version: null, fixs: [], ajouts: [], retraits: [], bots: [] });

// L'annonce écrite dans le commit, ou null. Une ligne qui n'est ni un titre ni un point de liste (signature, explication) ferme la section.
function written(message) {
  const out = empty();
  let part = null, found = false;
  for (const line of String(message).split('\n').slice(1)) {
    const head = HEAD.exec(flat(line)), item = /^\s*[->*]\s*(?:-\s*)?(.+)$/.exec(line), version = /^\s*version\s*:\s*(\d+\.\d+\.\d+)\s*$/i.exec(line), on = /^\s*sur\s*:\s*(.+)$/i.exec(line);
    if (version) out.version = version[1];
    else if (on) out.bots.push(...botsIn(on[1]));
    else if (head) { part = partOf(head[1]); found = true; const rest = line.slice(line.indexOf(':') + 1).trim(); if (rest) out[part].push(rest); }
    else if (item && part) out[part].push(item[1].trim());
    else if (/^\s{2,}\S/.test(line) && part && out[part].length) out[part][out[part].length - 1] += ` ${line.trim()}`; // suite d'un point sur la ligne suivante
    else if (line.trim()) part = null;
  }
  return found ? out : null;
}

// Ce qu'un client ne doit pas lire : du code, des fichiers, des adresses, une faille ou un token.
const CODE = [/\b[\w-]+\.(js|json|md|rs|swift|yml|html|css|png|sh|toml|ts|exe|ipa)\b/i, /\b(?!iOS|iPhone|iPad)[a-z]+[A-Z]\w*/, /\b\w+\.\w+\b(?=\s|$|\()/, /\b\w+[_]\w+\b/, /\bcatalog-|\b(utils|src|bots|events|commands)\//i, /https?:|discord\.gg|\b\d{1,3}(\.\d{1,3}){3}\b|\b[0-9a-f]{7,40}\b/i,
  /\b(commit|merge|branche|essais?|tests?|refactor|code|fichiers?|envoi|tronque|appel avec|faille|securite|token|secret|cle privee|mot de passe)\b/];
const technical = s => CODE.some((re, k) => re.test(k === CODE.length - 1 ? flat(s) : s));
// Jamais dans un salon public, même écrit exprès dans un commit.
const SECRET = /\b\d{1,3}(\.\d{1,3}){3}\b|[\w-]{23,30}\.[\w-]{6,7}\.[\w-]{27,}|\b(gh[pousr]_|github_pat_|gsk_|sk-)\w{10,}|PRIVATE KEY/;
const GONE = /^(retire|retirer|retrait|supprime|supprimer|suppression|enleve|enlever|fin de|fin du)\b|\bretrait (de|du|des)\b/;
const FIXED = /^(corrige|corriger|correction|fix|repare|reparer|retabli|retablit|remet|remettre|meme garde)\b|\b(bugs?|plante|plantait|erreurs?|corrige|repare|plus fiables?|ne .{2,40} plus|n'est plus|marchent|marche de nouveau|a nouveau)\b/;

// Le titre d'un commit sans annonce : « Gestion : nouvelle commande warnlist ».
function titled(message) {
  const title = String(message).split('\n')[0].trim(), m = /^(.{2,70}?)\s*:\s+(.{6,})$/.exec(title);
  if (!m || /^(merge|revert)\b/i.test(title)) return null;
  // « Manager : … » parle du manager de Mélanie, pas d'un bot vendu : ses clients n'ont pas à le lire.
  const bots = / (manager|raid|dmall|everyone|boost) /.test(` ${flat(m[1]).replace(/[^a-z0-9]+/g, ' ')} `) ? [] : botsIn(m[1]);
  // Une parenthèse technique s'enlève, le reste de la phrase peut rester clair.
  const said = m[2].replace(/\s*\(([^()]*)\)/g, (all, inside) => (technical(inside) ? '' : all)).trim();
  if (!bots.length || technical(said)) return null;
  const f = flat(said), part = GONE.test(f) ? 'retraits' : FIXED.test(f) ? 'fixs' : 'ajouts';
  return { ...empty(), [part]: [`${m[1].trim()} : ${said}`] };
}

const key = s => flat(s).replace(/[^a-z0-9+]+/g, ' ').trim();
// Ajoute des points à une annonce, sans doublon ni secret.
function add(into, from) {
  for (const p of PARTS) for (const x of from[p] || []) if (!SECRET.test(x) && !PARTS.some(q => into[q].some(y => key(y) === key(x)))) into[p].push(x);
  into.bots = [...new Set([...into.bots, ...(from.bots || [])])];
  if (from.version) into.version = from.version;
  return into;
}
const size = e => PARTS.reduce((n, p) => n + e[p].length, 0);

// Plusieurs titres sur la même commande (« Gestion : +perm … ») : les deux derniers suffisent, ils disent où elle en est.
function thin(out, titles) {
  const count = new Map(), about = x => { const cmd = /(?:^|\s)([+/][a-z]\w*|[A-Z]\?[a-z]+)/.exec(x.slice(x.indexOf(' : ') + 3)); return cmd ? `${flat(x.split(' : ')[0])} ${cmd[1]}` : x; };
  const all = PARTS.flatMap(p => out[p]).map(key), drop = new Set(all.filter((k, n) => titles.has(k) && all.some((o, m) => m !== n && o.startsWith(`${k} `))));
  for (const k of [...titles].reverse()) {
    const x = PARTS.flatMap(p => out[p]).find(y => key(y) === k), c = x && !drop.has(k) ? about(x) : null;
    if (!c) continue;
    count.set(c, (count.get(c) || 0) + 1);
    if (count.get(c) > 2) drop.add(k);
  }
  for (const p of PARTS) out[p] = out[p].filter(x => !drop.has(key(x)));
}
// Les commits, du plus ancien au plus récent : [{ sha, message }]
function collect(commits) {
  const out = empty(), titles = new Set();
  for (const { message } of commits) {
    const back = /^Revert "(.+)"/.exec(message);
    if (back) { const x = titled(back[1]); if (x) for (const p of PARTS) out[p] = out[p].filter(y => !x[p].some(z => key(z) === key(y))); continue; }
    const own = written(message), e = own || titled(message);
    if (!e) continue;
    for (const p of PARTS) e[p] = e[p].filter(x => !CACHE.test(x));
    e.bots = e.bots.filter(b => !CACHE.test(b));
    add(out, e);
    if (!own) for (const k of PARTS.flatMap(p => e[p]).map(key)) { titles.delete(k); titles.add(k); }
  }
  thin(out, titles);
  out.bots = [...new Set([...out.bots, ...PARTS.flatMap(p => out[p]).flatMap(x => botsIn(x.split(' : ')[0]))])];
  return out;
}

// ------------------------------------------------------------------ le message

// « Gestion : +hide cache le salon » devient « **Gestion** : `+hide` cache le salon ».
function pretty(line) {
  let s = String(line).replace(/\s+/g, ' ').trim();
  const m = /^([^:*`]{2,70}?) : (.+)$/.exec(s);
  if (m && botsIn(m[1]).length) s = `**${m[1]}** : ${m[2]}`;
  return s.split(/(`[^`]*`)/).map((x, k) => (k % 2 ? x : x.replace(/(^|[\s(«])([+/][a-zà-ÿ][\wà-ÿ-]*|[A-Z]\?[a-z]+)/g, '$1`$2`'))).join('');
}
function where(bots) {
  const list = bots.includes('*') ? [] : bots, n = list.length;
  if (!n || n > 6) return 'Sur l’ensemble des bots';
  return `Sur ${list.slice(0, -1).join(', ')}${n > 1 ? ' et ' : ''}${list.at(-1)}`;
}
const NONE = { fixs: 'Aucun bug corrigé cette fois.', ajouts: 'Rien de nouveau cette fois.', retraits: 'Aucune commande supprimée.' };
const TITLE = { fixs: 'Fixs', ajouts: 'Ajouts', retraits: 'Retraits' };
function render(e) {
  const role = roleId(), lines = Object.fromEntries(PARTS.map(p => [p, e[p].map(x => `> ${pretty(x)}`)]));
  const head = `# \`UPDATE: ${e.version}\` | <t:${Math.floor(e.at / 1000)}:D>`, foot = [role && `-# Mention : <@&${role}>`, `-# ${where(e.bots)}`].filter(Boolean).join('\n');
  const block = p => `## ${TITLE[p]} :\n${lines[p].length ? lines[p].join('\n') : `> ${NONE[p]}`}`;
  // Trop long pour Discord : la section la plus longue perd ses derniers points, et on le dit.
  const cut = { fixs: 0, ajouts: 0, retraits: 0 }, left = () => head.length + foot.length + PARTS.reduce((n, p) => n + block(p).length, 0);
  while (left() > MAX) {
    const p = PARTS.reduce((a, b) => (lines[b].join('').length > lines[a].join('').length ? b : a));
    if (cut[p]) lines[p].pop();
    if (lines[p].length < 2) { lines[p] = [`${lines[p][0].slice(0, 500)}…`]; break; }
    lines[p].pop(); cut[p]++;
    lines[p].push(`> Et ${cut[p]} de plus.`);
  }
  const c = brut(new ContainerBuilder()).addTextDisplayComponents(text(head)).addSeparatorComponents(sep()); // le format exact de Mélanie, sans icône ajoutée
  for (const p of PARTS) c.addTextDisplayComponents(text(block(p)));
  c.addSeparatorComponents(sep()).addTextDisplayComponents(text(foot));
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [], roles: role ? [role] : [] } };
}

// ------------------------------------------------------------------ numéro et envoi

const num = v => v.split('.').map(Number);
const newer = (a, b) => { const x = num(a), y = num(b); for (let k = 0; k < 3; k++) if (x[k] !== y[k]) return x[k] > y[k]; return false; };
function next(v) { let [a, b, c] = num(v); if (++c > 9) { c = 0; if (++b > 9) { b = 0; a++; } } return `${a}.${b}.${c}`; }
// Le plus grand numéro déjà dans le salon : une annonce écrite à la main compte aussi.
async function seen(channel) {
  const list = await channel.messages.fetch({ limit: 50 }).catch(() => null);
  let top = null;
  for (const m of list?.values?.() || []) {
    const all = `${m.content || ''} ${JSON.stringify((m.components || []).map(c => (c.toJSON ? c.toJSON() : c)))} ${JSON.stringify((m.embeds || []).map(x => [x.title, x.description]))}`;
    for (const [, v] of all.matchAll(/update\s*:?\s*v?(\d{1,3}\.\d{1,3}\.\d{1,3})(?![.\d])/gi)) if (!top || newer(v, top)) top = v;
  }
  return top;
}
async function open(client) {
  const id = channelId();
  if (!id) return { off: true };
  const channel = client.channels.cache.get(id) || await client.channels.fetch(id).catch(() => null);
  if (!channel?.send) return { error: `je ne vois pas le salon <#${id}>. Vérifie que je suis sur ce serveur et que je peux voir le salon.` };
  return { channel };
}
// Sans ce droit, le rôle est écrit mais personne n'est prévenu.
function pings(channel) {
  const role = roleId(), r = role && channel.guild?.roles?.cache.get(role), me = channel.guild?.members?.me;
  return !role || Boolean(r?.mentionable) || Boolean(me && channel.permissionsFor?.(me)?.has(PermissionFlagsBits.MentionEveryone));
}
const why = e => `${require('./explain').explain?.(e) || e?.message || 'Discord a refusé.'}`;

// Poste l'annonce, ou complète la dernière si elle est récente. Renvoie { text } pour la réponse de /sync, ou { error }.
async function publish(client, state, entry, { edit = false, now = Date.now() } = {}) {
  const { channel, off, error } = await open(client);
  if (off) return { off };
  if (error) return { error };
  const last = state.last;
  if (last?.id && last.channel === channel.id && (edit || (!entry.version && now - last.at < NEAR))) {
    const merged = edit ? { ...last, ...entry, version: last.version } : add({ ...last, fixs: [...last.fixs], ajouts: [...last.ajouts], retraits: [...last.retraits] }, { ...entry, version: null });
    try {
      const old = await channel.messages.fetch(last.id);
      await old.edit({ ...render(merged), allowedMentions: { parse: [] } });
      state.last = merged;
      return { text: `UPDATE ${merged.version} ${edit ? 'modifiée' : 'complétée'} : ${old.url || `<#${channel.id}>`}`, done: true };
    } catch (e) {
      if (edit) return { error: e?.code === 10008 ? 'la dernière annonce a été supprimée. Écris-en une nouvelle avec `/maj`.' : why(e) };
      // Supprimée entre-temps : une nouvelle part.
      if (e?.code !== 10008) return { error: why(e) };
    }
  }
  const top = [state.last?.version, await seen(channel)].filter(Boolean).reduce((a, b) => (a && newer(a, b) ? a : b), null);
  const version = entry.version && (!top || newer(entry.version, top)) ? entry.version : top ? next(top) : FIRST;
  const full = { version, at: now, channel: channel.id, fixs: entry.fixs, ajouts: entry.ajouts, retraits: entry.retraits, bots: entry.bots };
  try {
    const m = await channel.send(render(full));
    state.last = { ...full, id: m.id };
    return { text: `UPDATE ${version} postée : ${m.url || `<#${channel.id}>`}${pings(channel) ? '' : `\n-# Le rôle n’est pas prévenu : donne-moi la permission « Mentionner @everyone, @here et tous les rôles » dans ce salon.`}`, done: true };
  } catch (e) { return { error: why(e) }; }
}

// ------------------------------------------------------------------ quand l'annonce part

const get = url => require('./githublog').githubGet(url);
const short = list => list.map(c => ({ sha: c.sha, message: String(c.commit?.message || '') }));
async function pages(url, pick, max = 3) {
  const out = [];
  for (let p = 1; p <= max; p++) {
    const r = await get(`${url}${url.includes('?') ? '&' : '?'}per_page=100&page=${p}`), list = r.status === 200 ? pick(r.json) : null;
    if (!Array.isArray(list)) throw Object.assign(new Error(r.json?.message || `GitHub répond ${r.status}`), { status: r.status });
    out.push(...short(list));
    if (list.length < 100) break;
  }
  return out;
}
// Les commits à annoncer. La toute première fois, on part du dernier commit qui donne un numéro (« Version : 1.0.4 ») : tout l'historique serait illisible.
async function news(from, to) {
  if (from) return pages(`/compare/${from}...${to}`, j => j?.commits);
  const list = await pages(`/commits?sha=${to}`, j => j, 1), k = list.findIndex(c => written(c.message)?.version);
  return k < 0 ? [] : list.slice(0, k + 1).reverse();
}
const deployed = () => { try { return JSON.parse(fs.readFileSync(SYNC, 'utf8')).commitSha || null; } catch { return null; } };

let chain = Promise.resolve();
const queue = fn => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
let client = null;
// Au démarrage du manager : annonce ce qui est arrivé avec ce nouveau code.
function start(c) { client = c; return announce(); }
// sha : le code en place. Renvoie { text }, { error }, ou null s'il n'y a rien à annoncer.
const announce = (sha = deployed()) => queue(async () => {
  const state = load();
  if (!client || !sha || state.sha === sha || !channelId()) return null;
  let commits;
  try { commits = await news(state.sha, sha); } catch (e) {
    console.warn('[maj] GitHub :', e.message);
    // Un ancien point de départ effacé de GitHub : on repart du code en place, sans rien inventer.
    if (e.status === 404 && state.sha) save({ ...state, sha });
    return { error: `GitHub n’a pas donné la liste des changements (${e.message}).` };
  }
  const entry = collect(commits), r = size(entry) ? await publish(client, state, entry) : null;
  if (r?.error) { console.warn('[maj]', r.error); return r; } // elle repartira au prochain démarrage ou /sync
  save({ ...state, sha });
  return r;
});
// Une ligne pour la réponse de /sync.
const line = r => (!r ? '**Annonce :** rien de nouveau pour les clients' : r.error ? `**Annonce :** pas postée, ${r.error}` : r.text ? `**Annonce :** ${r.text}` : '');

// ------------------------------------------------------------------ /maj : écrire ou modifier une annonce à la main

const FIELDS = [['fixs', 'Fixs (un par ligne)'], ['ajouts', 'Ajouts (un par ligne)'], ['retraits', 'Retraits (un par ligne)'], ['bots', 'Bots concernés (vide : tous)']];
const owner = id => (config().ownerIds || []).map(String).includes(String(id));
function form(edit, last) {
  const modal = new ModalBuilder().setCustomId(`maj_form:${edit ? 'edit' : 'new'}`).setTitle(edit ? `Modifier l’annonce ${last.version}` : 'Nouvelle annonce de mise à jour');
  for (const [k, label] of FIELDS) {
    const input = new TextInputBuilder().setCustomId(k).setLabel(label).setStyle(k === 'bots' ? TextInputStyle.Short : TextInputStyle.Paragraph).setRequired(false).setMaxLength(k === 'bots' ? 300 : 3000);
    const now = !edit ? '' : k === 'bots' ? last.bots.filter(b => b !== '*').join(', ') : last[k].join('\n');
    if (now) input.setValue(now.slice(0, k === 'bots' ? 300 : 3000));
    else if (k === 'ajouts') input.setPlaceholder('Gestion : nouvelle commande +warnlist');
    modal.addComponents(new ActionRowBuilder().addComponents(input));
  }
  return modal;
}
async function command(i) {
  if (!owner(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
  const edit = Boolean(i.options.getBoolean('modifier')), last = load().last;
  if (edit && !last?.id) return i.reply(v2eph([text('Aucune annonce à modifier pour l’instant. Écris-en une avec `/maj`.')]));
  return i.showModal(form(edit, last));
}
async function submit(i, mode) {
  if (!owner(i.user.id)) return;
  const lines = k => i.fields.getTextInputValue(k).split('\n').map(x => x.replace(/^\s*(?:[>*-]\s+)+/, '').trim()).filter(Boolean), edit = mode === 'edit';
  const entry = { version: null, fixs: lines('fixs'), ajouts: lines('ajouts'), retraits: lines('retraits') }, on = i.fields.getTextInputValue('bots').trim();
  if (!size(entry)) return i.reply(v2eph([text('Écris au moins une ligne dans Fixs, Ajouts ou Retraits.')]));
  entry.bots = on ? botsIn(on) : [];
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const r = await queue(async () => { const state = load(); if (!edit) state.last = state.last && { ...state.last, at: 0 }; const x = await publish(i.client, state, entry, { edit }); if (x.done) save(state); return x; });
  const { components, flags } = v2([text(r.off ? 'Aucun salon n’est réglé pour les mises à jour (site, page « Manager », Salons).' : r.error ? `Annonce pas postée : ${r.error}` : r.text)]);
  return i.editReply({ components, flags });
}

module.exports = { CHANNEL, ROLE, start, announce, line, command, submit, collect, written, titled, render, next, load, FILE };
