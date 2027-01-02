// Les permissions des autres bots, réglées depuis Gestion : « +change -absence 1 », « +permbots ».
// La règle est gardée dans data/panel-config.json du bot visé (permBots) et appliquée par client.commandGate :
//   { <commande>: { level: 0 à 13 (0 = tout le monde, 12 = Gestions, 13 = Perm Admin), ids: [rôles et membres en plus], by: n° du bot Gestion } }
// Seul un owner du bot visé peut la changer : ses commandes peuvent toucher à tous ses serveurs.
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MentionableSelectMenuBuilder, StringSelectMenuBuilder,
} = require('discord.js');
const botowners = require('./botowners');
const guildconf = require('./guildconf');

// Les bots réglables. Ghost et OAuth2 restent à part : une erreur de permission y coûterait un serveur entier.
const TARGETS = new Set(['Sanction', 'Blacklist', 'Shield', 'Giveaway', 'Coin', 'Stats', 'Voice Master', 'Musique', 'Musique V2', 'Tribunal', 'Games']);
// Donner ou retirer des droits dans le bot lui-même reste réservé à ses owners.
const NEVER = {
  Games: ['config', 'noms', 'questions', 'paliers', 'donnerpoints', 'retirerpoints', 'zero'],
  Tribunal: ['config', 'noms', 'tribunal', 'panneau', 'debloquer'],
  Sanction: ['setperm', 'setgest', 'setmute', 'setchefgestion'],
  Shield: ['permission', 'owners', 'systeme'],
  Coin: ['prefix', 'botconfig', 'container', 'owner', 'unowner', 'owners', 'clearowners', 'resetcoins', 'setperm', 'delperm', 'setmanager', 'serverlist'],
};
// Celles-ci font monter quelqu'un en grade ou touchent à tout : elles se règlent une par une, jamais avec « toutes ».
const ALONE = { Shield: ['secur', 'antibot', 'antiadmin', 'antiban', 'antidown', 'antieveryone', 'antiupdate', 'antiwebhook', 'antichannel', 'antirole', 'antilink', 'antiscam', 'punition', 'server', 'bypass', 'agecompte', 'lockdown', 'filtre', 'captcha', 'raidmode', 'raidlog'], Sanction: ['rank', 'gestion'], Blacklist: ['unblacklistall', 'unbanall'], Coin: ['reset'] };
const isGestion = product => /^Gestion/.test(product || '');
const TOP = { 12: 'Gestions', 13: 'Perm Admin' }; // comme GESTION_LEVEL et ADMIN_LEVEL dans src/permissions.js de Gestion
const levelName = n => (n === 0 ? 'Public' : TOP[n] || `Perm ${n}`);

const live = new Map(); // n° de l'abonnement -> { client, sub, dir }
const attach = (client, sub, dir) => { live.set(sub.id, { client, sub, dir }); };
const forget = id => { live.delete(id); };
const all = () => [...live.values()]; // les bots en marche (utils/secur.js)
const on = (b, gid) => b.client.isReady?.() && b.client.guilds.cache.has(gid);
const owns = (b, userId) => botowners.isOwner(b.sub, b.dir, userId);

// ------------------------------------------------------------------ contrôle, côté bot visé

// Le bot Gestion qui décide : celui qui a posé la règle, sinon un autre du même owner sur ce serveur.
function controller(sub, dir, gid, by) {
  const all = [...live.values()].filter(b => isGestion(b.sub.product) && on(b, gid) && botowners.isOwner(sub, dir, b.sub.ownerId));
  return all.find(b => b.sub.id === by) || all[0] || null;
}
function levelOf(boss, guild, member, userId) {
  try { return require(path.join(boss.dir, 'src/permissions.js')).memberLevel(guild, member, userId); } catch (e) { console.error('[permbots]', e.message); return 0; }
}
// null : pas de règle, le bot garde les siennes. Sinon { ok, level, boss }.
// Sans bot Gestion en ligne, on ne connaît plus les perms : la règle attend son retour.
function check(sub, dir, { guild, member, userId }, name) {
  const rule = guild && guildconf.get(dir, guild.id).permBots?.[name];
  if (!rule) return null;
  const boss = controller(sub, dir, guild.id, rule.by);
  if (!boss) return null;
  const yes = { ok: true, level: rule.level, boss };
  if (botowners.isOwner(sub, dir, userId)) return yes;
  if ((rule.ids || []).some(id => id === String(userId) || member?.roles?.cache?.has(id))) return yes;
  if (rule.level === undefined) return null;
  return rule.level === 0 || levelOf(boss, guild, member, userId) >= rule.level ? yes : { ...yes, ok: false };
}
const refusal = v => `Cette commande demande la **${levelName(v.level)}** de <@${v.boss.client.user.id}>.`;

// Pendant une commande donnée par Gestion, le bot peut savoir qu'elle est permise (globalThis.__glowGranted() = son nom).
const running = new AsyncLocalStorage();
const run = (name, fn) => running.run(name, fn);

// ------------------------------------------------------------------ réglage, côté Gestion

function prefixOf(b, gid) {
  const own = b.sub.product === 'Coin' && b.client.db?.prefix?.[gid];
  return String(own || botowners.prefixOf(b.dir, gid) || '/');
}
function namesOf(b) {
  const no = new Set(NEVER[b.sub.product] || []);
  return require('./botpanel').commandNames(b.sub.product, b.dir, b.client).filter(n => !no.has(n) && n !== 'owner');
}
const allOf = b => namesOf(b).filter(n => !ALONE[b.sub.product]?.includes(n));
const aside = b => { const l = (ALONE[b.sub.product] || []).filter(n => namesOf(b).includes(n)); return l.length ? `\n-# À régler une par une, par sécurité : ${l.map(n => `\`${n}\``).join(', ')}.` : ''; };
const meOf = client => [...live.values()].find(b => b.client === client);
// Les bots réglables depuis ce Gestion : en ligne, sur ce serveur, et au même owner.
function around(client, gid) {
  const me = meOf(client);
  if (!me) return [];
  return [...live.values()].filter(b => TARGETS.has(b.sub.product) && on(b, gid) && botowners.isOwner(b.sub, b.dir, me.sub.ownerId));
}
const titleOf = b => b.sub.name || b.sub.product;
const flat = s => String(s || '').toLowerCase().replace(/[\s_-]+/g, '');
// Les autres noms d'une commande (S?u pour S?stats).
function realName(b, word) {
  const names = namesOf(b);
  if (names.includes(word)) return word;
  let real = null;
  try { real = b.sub.product === 'Stats' ? require(path.join(b.dir, 'src/cmds.js')).ALIASES[word] : null; } catch {}
  real ||= [...(b.client.commands?.values?.() || [])].find(c => c.aliases?.includes?.(word))?.name;
  return names.includes(real) ? real : null;
}
// « -absence », « -all », « sanction:absence », « absence » : [{ bot, names }]
function find(client, gid, raw) {
  const word = String(raw || '').trim().toLowerCase(), bots = around(client, gid);
  const pick = (b, w) => { const n = w === 'all' ? null : realName(b, w); return w === 'all' ? [{ bot: b, names: allOf(b), all: true }] : n ? [{ bot: b, names: [n] }] : []; };
  const named = /^([^:]{2,}):(.+)$/.exec(word);
  if (named) return bots.filter(b => [b.sub.product, b.sub.name].some(n => flat(n) === flat(named[1]))).flatMap(b => pick(b, named[2].trim()));
  const hits = bots.flatMap(b => { const p = prefixOf(b, gid).toLowerCase(); return word.startsWith(p) && word.length > p.length ? pick(b, word.slice(p.length)) : []; });
  const bare = word.replace(/^\//, ''); // « /absence » ou « absence »
  return hits.length || bare === 'all' || !/^[a-z0-9]/.test(bare) ? hits : bots.flatMap(b => pick(b, bare));
}
const rulesOf = (b, gid) => guildconf.get(b.dir, gid).permBots || {};
function write(b, gid, by, names, edit) {
  const rules = { ...rulesOf(b, gid) };
  for (const n of names) {
    const r = { level: rules[n]?.level, ids: [...(rules[n]?.ids || [])], by };
    edit(r);
    if (r.level === undefined) delete r.level;
    r.ids = [...new Set(r.ids)].slice(0, 25);
    if (!r.ids.length) delete r.ids;
    if (r.level === undefined && !r.ids) delete rules[n]; else rules[n] = r;
  }
  guildconf.set(b.dir, gid, { permBots: rules });
}
const mention = (guild, id) => (guild.roles.cache.has(id) ? `<@&${id}>` : `<@${id}>`);
const ruleText = (guild, r) => [r.level === undefined ? null : `**${levelName(r.level)}**`, ...(r.ids || []).map(id => mention(guild, id))].filter(Boolean).join(', ');
const notOwner = b => `Seuls les owners de **${titleOf(b)}** peuvent régler ses permissions.`;

// Le texte tapé vise-t-il un autre bot ? Fait le changement et renvoie { ok, text }, ou null si aucun bot n'a cette commande.
// `level` (0 à 13) ou `ids` ; `remove` pour l'enlever.
function change({ client, guild, userId, raw, level = null, ids = [], remove = false }) {
  const hits = find(client, guild.id, raw), me = meOf(client);
  if (!hits.length) return null;
  if (hits.length > 1) {
    const [a] = hits, w = a.all ? 'all' : a.names[0];
    return { ok: false, text: `Plusieurs bots ont cette commande. Précise lequel : ${hits.map(h => `\`${flat(h.bot.sub.product)}:${h.all ? 'all' : h.names[0] || w}\``).join(' ou ')}.` };
  }
  const { bot, names, all } = hits[0], p = prefixOf(bot, guild.id);
  if (!owns(bot, userId)) return { ok: false, text: notOwner(bot) };
  if (level === null && !ids.length) return { ok: false, text: 'Donne un niveau (public, 1 à 11, gestion, admin) ou mentionne un rôle / un membre.' };
  const what = all ? `Les **${names.length}** commandes de **${titleOf(bot)}**` : `\`${p}${names[0]}\` (**${titleOf(bot)}**)`;
  if (remove) {
    const rules = rulesOf(bot, guild.id), had = names.filter(n => rules[n] && (level !== null ? rules[n].level === level : ids.some(id => rules[n].ids?.includes(id))));
    if (!had.length) return { ok: false, text: all ? 'Aucune commande de ce bot n’a cette règle.' : `${what} n’a pas cette règle.` };
    write(bot, guild.id, me.sub.id, had, r => { if (level !== null) r.level = undefined; else r.ids = r.ids.filter(id => !ids.includes(id)); });
    return { ok: true, text: level !== null ? `${what} : retour aux règles du bot.` : `${ids.map(id => mention(guild, id)).join(', ')} n’a plus cet accès : ${what}.` };
  }
  write(bot, guild.id, me.sub.id, names, r => { if (level !== null) r.level = level; else r.ids.push(...ids); });
  const open = level === 0 ? 'ouvert à **tout le monde**' : `accès à partir de la **${levelName(level)}**`;
  return { ok: true, text: `${level !== null ? `${what} : ${open}.` : `${ids.map(id => mention(guild, id)).join(', ')} peut maintenant utiliser : ${what}.`}${all ? aside(bot) : ''}` };
}
// +resetperm : enlève les règles posées sur les bots de cette personne. what : all, command, specific ou ids.
function reset({ client, guild, userId, what = 'all', ids = [] }) {
  const me = meOf(client);
  let n = 0;
  for (const b of around(client, guild.id)) {
    const rules = rulesOf(b, guild.id), names = Object.keys(rules);
    if (!names.length || !owns(b, userId)) continue;
    write(b, guild.id, me.sub.id, names, r => {
      if (what === 'all' || what === 'command') r.level = undefined;
      if (what === 'all' || what === 'specific') r.ids = [];
      if (what === 'ids') r.ids = r.ids.filter(id => !ids.includes(id));
    });
    n += names.filter(k => JSON.stringify(rulesOf(b, guild.id)[k]?.ids) !== JSON.stringify(rules[k].ids) || rulesOf(b, guild.id)[k]?.level !== rules[k].level).length;
  }
  return n;
}
// Les commandes d'autres bots ouvertes à ce niveau, pour +helpall.
const lines = (client, gid, level) => around(client, gid).flatMap(b => Object.entries(rulesOf(b, gid)).filter(([, r]) => r.level === level).map(([n]) => `${prefixOf(b, gid)}${n} (${titleOf(b)})`)).sort();

// ------------------------------------------------------------------ panneau : bot, puis commande, puis accès

const row = c => new ActionRowBuilder().addComponents(c);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
const plain = r => (r ? [r.level === undefined ? null : levelName(r.level), r.ids?.length ? `${r.ids.length} accès en plus` : null].filter(Boolean).join(', ') : 'Règles du bot');

function home(client, guild, userId) {
  const bots = around(client, guild.id).filter(b => owns(b, userId)).slice(0, 25);
  if (!bots.length) {
    return { title: 'Permissions des autres bots', body: `Aucun autre bot à régler ici.\nIl faut un bot ${[...TARGETS].filter(t => t !== 'Musique V2').join(', ')} qui soit en ligne, sur ce serveur, et dont tu es owner.`, rows: [] };
  }
  const list = bots.map(b => { const n = Object.keys(rulesOf(b, guild.id)).length; return `**${titleOf(b)}** (<@${b.client.user.id}>), préfixe \`${prefixOf(b, guild.id)}\` : ${n ? `${n} commande${n > 1 ? 's' : ''} réglée${n > 1 ? 's' : ''}` : 'rien de réglé'}`; });
  return {
    title: 'Permissions des autres bots',
    body: `Choisis quelle perm de ce bot donne accès aux commandes de tes autres bots.\n\n${list.join('\n')}`,
    rows: [row(new StringSelectMenuBuilder().setCustomId(`pb_bot:${userId}`).setPlaceholder('Choisir un bot')
      .addOptions(bots.map(b => ({ label: cut(titleOf(b), 100), value: String(b.sub.id), description: cut(b.sub.product, 100) }))))],
  };
}
function botScreen(b, guild, userId) {
  const p = prefixOf(b, guild.id), rules = rulesOf(b, guild.id), names = namesOf(b);
  const set = Object.keys(rules).sort().map(n => `\`${p}${n}\` : ${ruleText(guild, rules[n])}`);
  const items = [['*', 'Toutes les commandes', `${allOf(b).length} commandes d’un coup`], ...names.map(n => [n, `${p}${n}`, plain(rules[n])])];
  const rows = [];
  for (let k = 0; k < items.length && rows.length < 8; k += 25) {
    const part = items.slice(k, k + 25), first = part[k ? 0 : 1] || part[0];
    rows.push(row(new StringSelectMenuBuilder().setCustomId(`pb_cmd${k / 25}:${userId}:${b.sub.id}`).setPlaceholder(cut(`Commandes de ${first[1]} à ${part.at(-1)[1]}`, 150))
      .addOptions(part.map(([value, label, description]) => ({ value, label: cut(label, 100), description: cut(description, 100) })))));
  }
  rows.push(row(button(`pb_home:${userId}`, 'Changer de bot')));
  return { title: titleOf(b), body: `${set.length ? cutLines(set) : 'Aucune commande réglée ici.'}\n\n-# Les autres commandes gardent les règles du bot.`, rows };
}
function cutLines(list, max = 3000) {
  const out = [];
  let size = 0;
  for (const l of list) { size += l.length + 1; if (size > max) return `${out.join('\n')}\n… et ${list.length - out.length} autres`; out.push(l); }
  return out.join('\n');
}
function commandScreen(b, guild, userId, name) {
  const all = name === '*', r = all ? {} : rulesOf(b, guild.id)[name] || {}, p = prefixOf(b, guild.id), key = `${userId}:${b.sub.id}:${name}`;
  const grants = level => { try { return require(path.join(controller(b.sub, b.dir, guild.id).dir, 'src/permissions.js')).state(guild.id).grants[level]?.length || 0; } catch { return 0; } };
  const levels = [
    { value: 'd', label: 'Règles du bot', description: 'Comme si rien n’était réglé ici' },
    { value: '0', label: 'Public', description: 'Tout le monde' },
    ...Array.from({ length: 13 }, (_, k) => k + 1).map(n => { const k = grants(n); return { value: String(n), label: `${levelName(n)}${n < 13 ? ' et plus' : ''}`, description: k ? `${k} rôle${k > 1 ? 's' : ''} ou membre${k > 1 ? 's' : ''} à ce niveau` : 'Personne pour l’instant (+setperm)' }; }),
  ].map(o => ({ ...o, default: !all && o.value === (r.level === undefined ? 'd' : String(r.level)) }));
  const rows = [row(new StringSelectMenuBuilder().setCustomId(`pb_lvl:${key}`).setPlaceholder('Qui a accès ?').addOptions(levels))];
  if (!all) {
    const who = new MentionableSelectMenuBuilder().setCustomId(`pb_who:${key}`).setPlaceholder('Rôles ou membres en plus').setMinValues(0).setMaxValues(25);
    for (const id of r.ids || []) if (guild.roles.cache.has(id)) who.addDefaultRoles(id); else who.addDefaultUsers(id);
    rows.push(row(who));
  }
  rows.push(row(button(`pb_back:${userId}:${b.sub.id}`, 'Retour aux commandes')));
  return {
    title: all ? `Toutes les commandes de ${titleOf(b)}` : `${p}${name}`,
    body: all ? `Le choix remplace le niveau de **${allOf(b).length}** commandes de ce bot.${aside(b)}` : `**Bot :** ${titleOf(b)}\n**Accès :** ${ruleText(guild, r) || 'règles du bot'}`,
    rows,
  };
}
// Répond aux menus du panneau. Renvoie l'écran suivant, ou { error } à montrer à la personne seule.
function onInteraction(i) {
  const [act, uid, subId, ...rest] = i.customId.slice(3).split(':'), name = rest.join(':');
  if (i.user.id !== uid) return { error: 'Ce menu ne t’appartient pas.' };
  if (act === 'home') return home(i.client, i.guild, uid);
  const id = act === 'bot' ? i.values[0] : subId, b = around(i.client, i.guild.id).find(x => String(x.sub.id) === id);
  if (!b) return { error: 'Ce bot n’est plus en ligne ou n’est plus sur ce serveur.' };
  if (!owns(b, uid)) return { error: notOwner(b) };
  if (act === 'bot' || act === 'back') return botScreen(b, i.guild, uid);
  if (act.startsWith('cmd')) return commandScreen(b, i.guild, uid, i.values[0]);
  const names = name === '*' ? allOf(b) : namesOf(b).filter(n => n === name);
  if (!names.length) return { error: 'Cette commande n’existe plus.' };
  write(b, i.guild.id, meOf(i.client).sub.id, names, r => {
    if (act === 'lvl') r.level = i.values[0] === 'd' ? undefined : Number(i.values[0]);
    else r.ids = [...i.values];
  });
  return name === '*' ? botScreen(b, i.guild, uid) : commandScreen(b, i.guild, uid, name);
}

globalThis.__glowPermBots = { change, reset, lines, home, onInteraction };
globalThis.__glowGranted = () => running.getStore() || null;

module.exports = { live: all, attach, forget, check, refusal, run, find, around, change, reset, lines, home, onInteraction, TARGETS, NEVER };
