const { ContainerBuilder, TextDisplayBuilder } = require('discord.js');
const { shop, V2, view, send, whisper, button, row, rand, stamp, amountOf, listen, cap, ButtonStyle, nf, liste } = require('./ui');
const { account, lock, save } = require('./store');
const teams = require('./teams');

const H = 3600000, MIN = 60000;
const say = (ctx, title, body) => send(ctx.message, title, body);
const err = (ctx, body) => say(ctx, 'Erreur', body);
const acc = (ctx, id = ctx.me) => account(ctx.client, ctx.gid, id);
const store = (ctx, key, init = {}) => ((ctx.client.db[key] ??= {})[ctx.gid] ??= init);
const foe = ctx => (ctx.target && ctx.target.id !== ctx.me ? acc(ctx, ctx.target.id) : null);
const int = raw => (/^\d{1,12}$/.test(raw ?? '') ? Number(raw) : 0);
const clean = s => s.replace(/[<@`*_\n]/g, '').trim().slice(0, 30);

function ready(ctx, key, ms) {
  const a = acc(ctx);
  const left = a.cd?.[key] ?? 0;
  if (left > Date.now()) { say(ctx, 'Patiente', `Reviens ${stamp(left)}.`); return false; }
  (a.cd ??= {})[key] = Date.now() + ms;
  return true;
}
function free(ctx) {
  if ((acc(ctx).jail ?? 0) <= Date.now()) return true;
  say(ctx, 'Prison', `Tu es en prison jusqu'à ${stamp(acc(ctx).jail)}.`);
  return false;
}
const perm = run => ctx => (ctx.hasPerm ? run(ctx) : say(ctx, 'Refusé', "Tu n'as pas la permission."));
const pay = (ctx, price) => {
  const a = acc(ctx);
  if (a.wallet < price) { err(ctx, `Il te faut **${nf(price)}** coins dans ton portefeuille.`); return false; }
  a.wallet -= price;
  return true;
};

// ---------- Illégal et métiers ----------
const TOOLS = { crochet: 1500, gants: 2500, masque: 4000 };
const SECU = { physique: 5000, cyber: 5000 };
const bonus = a => (a.tools ?? []).length * 0.05;

function crime(ctx, { key, job, secu, source, rate, chance, title }) {
  const a = acc(ctx), v = foe(ctx);
  if (job && a.metier !== job) return err(ctx, `Métier **${job}** requis (\`${ctx.p}job ${job}\`).`);
  if (!v) return err(ctx, `\`${ctx.p}${key} @membre\``);
  if ((v[source] ?? 0) < 1) return err(ctx, "Il n'y a rien à prendre.");
  if (!free(ctx) || !ready(ctx, key, 2 * H)) return;
  let text;
  if (Math.random() < chance + bonus(a) - (v.secu?.[secu] ? 0.2 : 0)) {
    const n = Math.max(1, Math.floor(v[source] * rate));
    v[source] -= n;
    a[source === 'crypto' ? 'crypto' : 'wallet'] = (a[source === 'crypto' ? 'crypto' : 'wallet'] ?? 0) + n;
    a.wanted = Date.now() + H;
    text = `Réussi : **+${n}** ${source === 'crypto' ? 'crypto' : 'coins'}.`;
  } else {
    a.jail = Date.now() + 15 * MIN;
    text = `Raté. En prison jusqu'à ${stamp(a.jail)}.`;
  }
  save(ctx.client);
  return say(ctx, title, text);
}

function arrest(ctx) {
  const a = acc(ctx), v = foe(ctx);
  if (a.metier !== 'policier') return err(ctx, `Métier **policier** requis (\`${ctx.p}job policier\`).`);
  if (!v || !(v.wanted > Date.now())) return err(ctx, "Ce membre n'est pas recherché.");
  if (!ready(ctx, 'arrest', H)) return;
  v.wanted = 0; v.jail = Date.now() + 30 * MIN; a.wallet += 750; save(ctx.client);
  return say(ctx, 'Arrestation', `<@${ctx.target.id}> est en prison. Prime : **750** coins.`);
}

function shopillegal(ctx) {
  const a = acc(ctx), item = ctx.args[0]?.toLowerCase();
  if (!Object.hasOwn(TOOLS, item ?? '')) return say(ctx, 'Marché noir', Object.entries(TOOLS).map(([n, c]) => `\`${n}\` : ${nf(c)} coins (+5 %)`).join('\n') + `\n\n\`${ctx.p}shopillegal nom\``);
  if ((a.tools ??= []).includes(item)) return err(ctx, "Tu l'as déjà.");
  if (!pay(ctx, TOOLS[item])) return;
  a.tools.push(item); save(ctx.client);
  return say(ctx, 'Marché noir', `**${cap(item)}** acheté.`);
}

function securite(ctx) {
  const a = acc(ctx), type = ctx.args[0]?.toLowerCase();
  if (!Object.hasOwn(SECU, type ?? '')) return say(ctx, 'Sécurité', Object.keys(SECU).map(n => `\`${n}\` : ${a.secu?.[n] ? 'active' : `${nf(SECU[n])} coins`}`).join('\n') + `\n\n\`${ctx.p}securite physique|cyber\``);
  if (a.secu?.[type]) return err(ctx, 'Déjà active.');
  if (!pay(ctx, SECU[type])) return;
  (a.secu ??= {})[type] = true; save(ctx.client);
  return say(ctx, 'Sécurité', `Sécurité **${type}** active.`);
}

function pegre(ctx) {
  const a = acc(ctx);
  return say(ctx, 'Pègre', `Matériel : ${(a.tools ?? []).join(', ') || 'aucun'} (**+${Math.round(bonus(a) * 100)} %**)\nRecherché : ${a.wanted > Date.now() ? `oui, jusqu'à ${stamp(a.wanted)}` : 'non'}\nMétiers : \`job braqueur\`, \`job hacker\`, \`job tueur\``);
}

// ---------- Crypto et revenus passifs ----------
const price = () => 80 + ((Math.floor(Date.now() / (12 * H)) * 2654435761) >>> 0) % 241;

function crypto(ctx) {
  const a = acc(ctx), [action, raw] = ctx.args;
  a.crypto ??= 0;
  const c = price();
  if (action === 'buy' || action === 'sell') {
    const n = int(raw);
    if (!n || (action === 'sell' && n > a.crypto)) return err(ctx, 'Quantité invalide.');
    if (action === 'buy') { if (!pay(ctx, n * c)) return; a.crypto += n; } else { a.crypto -= n; a.wallet += n * c; }
    save(ctx.client);
  }
  return say(ctx, 'Crypto', `Cours : **${nf(c)}** coins\nTu possèdes : **${a.crypto}**\n\`${ctx.p}crypto buy|sell quantité\``);
}

const ASSETS = { kiosque: [3000, 25], usine: [15000, 140], hotel: [60000, 600] };
function passive(ctx, key, list, title, unit) {
  const a = acc(ctx), [action, name, raw] = ctx.args;
  const own = (a[key] ??= { n: {}, at: Date.now() });
  const rate = Object.entries(own.n).reduce((t, [k, n]) => t + list[k][1] * n, 0);
  const hours = Math.min(24, Math.floor((Date.now() - own.at) / H));
  const collect = () => { if (hours > 0) { a[unit] = (a[unit] ?? 0) + hours * rate; own.at = Date.now(); } return hours * rate; };
  const label = unit === 'wallet' ? 'coins' : 'crypto';
  if (action === 'collect') { const n = collect(); save(ctx.client); return say(ctx, title, `Récolté : **${n}** ${label}.`); }
  if (action === 'buy') {
    const n = int(raw) || 1;
    if (!Object.hasOwn(list, name ?? '') || n > 100) return err(ctx, `\`${ctx.p}${ctx.command} buy ${Object.keys(list).join('|')} n\``);
    if (!pay(ctx, list[name][0] * n)) return;
    collect();
    own.n[name] = (own.n[name] ?? 0) + n;
    own.at = Date.now(); save(ctx.client);
    return say(ctx, title, `Achat : **${n} ${name}**.`);
  }
  return say(ctx, title, Object.entries(list).map(([k, [c, g]]) => `\`${k}\` : ${nf(c)} coins, +${g} ${label}/h (tu en as ${own.n[k] ?? 0})`).join('\n') + `\n\nÀ récolter : **${hours * rate}** ${label}\n\`${ctx.p}${ctx.command} buy nom n\` · \`${ctx.p}${ctx.command} collect\``);
}

// ---------- Entreprise ----------
const firms = ctx => store(ctx, 'firms');
const firmOf = (ctx, id = ctx.me) => Object.entries(firms(ctx)).find(([owner, f]) => owner === id || f.staff.includes(id));
function entreprise(ctx) {
  const [action, ...rest] = ctx.args;
  const mine = firmOf(ctx);
  if (action === 'create') {
    const name = clean(rest.join(' '));
    if (mine || name.length < 2) return err(ctx, mine ? 'Tu es déjà dans une entreprise.' : 'Nom invalide.');
    if (!pay(ctx, 10000)) return;
    firms(ctx)[ctx.me] = { name, staff: [], cash: 0 }; save(ctx.client);
    return say(ctx, 'Entreprise', `**${name}** est créée.`);
  }
  if (!mine) return err(ctx, `\`${ctx.p}entreprise create nom\` (10000 coins)`);
  const [owner, f] = mine;
  if (action === 'invest') {
    const n = amountOf(rest[0], acc(ctx).wallet);
    if (n <= 0) return err(ctx, `\`${ctx.p}entreprise invest montant|all\``);
    if (!pay(ctx, n)) return;
    f.cash += n; save(ctx.client);
  }
  return say(ctx, f.name, `Patron : <@${owner}>\nEmployés : ${f.staff.map(i => `<@${i}>`).join(', ') || 'aucun'}\nCapital : **${f.cash}**\nSalaire : **${wage(f)}** / heure`);
}
const wage = f => 100 + Math.min(900, Math.floor(f.cash / 500));
function salaire(ctx) {
  const mine = firmOf(ctx);
  if (!mine) return err(ctx, "Tu n'es dans aucune entreprise.");
  if (!ready(ctx, 'salaire', H)) return;
  acc(ctx).wallet += wage(mine[1]); save(ctx.client);
  return say(ctx, 'Salaire', `**+${nf(wage(mine[1]))}** coins.`);
}
function recruter(ctx) {
  const f = firms(ctx)[ctx.me];
  if (!f || !foe(ctx)) return err(ctx, `Patron seulement : \`${ctx.p}recruter @membre\``);
  if (firmOf(ctx, ctx.target.id) || f.staff.length >= 10) return err(ctx, 'Membre déjà employé, ou équipe complète.');
  return confirm(ctx, `<@${ctx.target.id}>, rejoindre **${f.name}** ?`, 'Recrutement', () => {
    if (firmOf(ctx, ctx.target.id)) return 'Plus possible.';
    f.staff.push(ctx.target.id); save(ctx.client);
    return `<@${ctx.target.id}> rejoint **${f.name}**.`;
  });
}
function licencier(ctx) {
  const f = firms(ctx)[ctx.me];
  if (!f || !ctx.target || !f.staff.includes(ctx.target.id)) return err(ctx, `\`${ctx.p}licencier @employé\``);
  f.staff = f.staff.filter(i => i !== ctx.target.id); save(ctx.client);
  return say(ctx, f.name, `<@${ctx.target.id}> est licencié.`);
}

// Acceptation par le membre visé
async function confirm(ctx, body, title, accept) {
  const msg = await send(ctx.message, title, body, [row(button('yes', 'Accepter', ButtonStyle.Success))], [ctx.target.id]);
  listen(msg, 60000, async (i, c) => {
    if (i.user.id !== ctx.target.id) return whisper(i, 'Refusé', "Ce n'est pas pour toi.");
    c.stop('done');
    await i.update(view(title, accept(), []));
  }, async reason => { if (reason !== 'done') await msg.edit(view(title, 'Expiré.', [])); });
}

// ---------- Cartes ----------
const RANKS = ['Commune', 'Rare', 'Épique', 'Légendaire'];
const NAMES = ['Renard', 'Hibou', 'Loup', 'Tigre', 'Aigle', 'Dragon'];
function carddrop(ctx) {
  if (!ready(ctx, 'carddrop', 30 * MIN)) return;
  const r = rand(1, 100), rank = r <= 60 ? 0 : r <= 85 ? 1 : r <= 97 ? 2 : 3;
  const card = `${NAMES[rand(0, NAMES.length - 1)]} (${RANKS[rank]})`;
  (acc(ctx).cards ??= []).push(card); save(ctx.client);
  return say(ctx, 'Carte', `Tu obtiens : **${card}**`);
}
function mycards(ctx) {
  const count = {};
  for (const c of acc(ctx, ctx.target?.id ?? ctx.me).cards ?? []) count[c] = (count[c] ?? 0) + 1;
  return say(ctx, 'Collection', Object.entries(count).map(([c, n]) => `${c} x${n}`).join('\n') || 'Aucune carte.');
}
const best = a => Math.max(-1, ...(a.cards ?? []).map(c => RANKS.findIndex(r => c.includes(r))));
function duel(ctx) {
  const v = foe(ctx), bet = int(ctx.args[1]);
  if (!v || !bet) return err(ctx, `\`${ctx.p}duel @membre mise\``);
  return confirm(ctx, `<@${ctx.target.id}>, duel de cartes pour **${nf(bet)}** coins ?`, 'Duel', () => {
    const l = lock(ctx.client, ctx.gid, [ctx.me, ctx.target.id], bet);
    if (l.error) return l.error;
    const x = best(acc(ctx)) * 10 + rand(0, 15), y = best(v) * 10 + rand(0, 15);
    l.settle(x === y ? { [ctx.me]: bet, [ctx.target.id]: bet } : { [x > y ? ctx.me : ctx.target.id]: bet * 2 });
    return x === y ? 'Égalité : mises rendues.' : `<@${x > y ? ctx.me : ctx.target.id}> remporte **${nf(bet * 2)}** coins.`;
  });
}

// ---------- Échanges, giveaway, enchère ----------
function trade(ctx) {
  const v = foe(ctx), name = ctx.args.slice(1).join(' ').toLowerCase();
  const a = acc(ctx), i = (a.items ?? []).findIndex(x => x.toLowerCase() === name);
  if (!v || i < 0) return err(ctx, `\`${ctx.p}trade @membre objet\``);
  (v.items ??= []).push(...a.items.splice(i, 1)); save(ctx.client);
  return say(ctx, 'Échange', `Objet donné à <@${ctx.target.id}>.`);
}
async function giveaway(ctx) {
  const n = int(ctx.args[0]), s = Math.min(3600, int(ctx.args[1]) || 60);
  if (!n) return err(ctx, `\`${ctx.p}giveaway montant [secondes]\``);
  const g = { gid: ctx.gid, n, end: Date.now() + s * 1000, players: [] };
  // Hors owner, le lot sort du portefeuille de celui qui lance : le giveaway ne crée pas de coins.
  if (!ctx.isOwner) {
    if (!pay(ctx, n)) return;
    g.by = ctx.me;
    save(ctx.client);
  }
  const msg = await send(ctx.message, 'Giveaway', gwBody(g), GW_ROWS()).catch(e => { refund(ctx.client, g); throw e; });
  g.channel = msg.channelId;
  (ctx.client.db.gifts ??= {})[msg.id] = g;
  save(ctx.client);
  runGiveaway(ctx.client, msg, g);
}
const GW_ROWS = () => [row(button('join', 'Participer', ButtonStyle.Success))];
const gwBody = g => `**${nf(g.n)}** coins à gagner. Fin ${stamp(g.end)}.\nParticipants : **${g.players.length}**`;
function runGiveaway(client, msg, g) {
  listen(msg, Math.max(1000, g.end - Date.now()), async i => {
    if (!g.players.includes(i.user.id)) { g.players.push(i.user.id); save(client); }
    await i.update(view('Giveaway', gwBody(g), GW_ROWS()));
  }, async reason => {
    if (!client.token) return; // bot arrêté : le giveaway reprend au prochain démarrage
    delete client.db.gifts?.[msg.id];
    // Message, salon ou serveur supprimé : giveaway annulé, rien à tirer.
    if (['messageDelete', 'channelDelete', 'threadDelete', 'guildDelete'].includes(reason)) { refund(client, g); return save(client); }
    const w = g.players[rand(0, g.players.length - 1)];
    if (w) { account(client, g.gid, w).wallet += g.n; save(client); }
    else refund(client, g);
    save(client);
    const back = g.by ? `\n<@${g.by}> récupère ses **${nf(g.n)}** coins.` : '';
    await msg.edit(view('Giveaway terminé', w ? `<@${w}> gagne **${nf(g.n)}** coins.` : `Aucun participant.${back}`, [])).catch(() => {});
  });
}
function refund(client, g) {
  if (!g.by) return;
  account(client, g.gid, g.by).wallet += g.n;
  save(client);
}
// Au démarrage : les giveaways en cours reprennent avec leurs participants, au lieu de rester bloqués.
async function resume(client) {
  for (const [id, g] of Object.entries(client.db.gifts ?? {})) {
    const channel = await client.channels.fetch(g.channel).catch(() => null);
    const msg = await channel?.messages?.fetch(id).catch(() => null);
    if (msg) runGiveaway(client, msg, g);
    else { delete client.db.gifts[id]; refund(client, g); save(client); } // message supprimé : giveaway annulé
  }
}
async function enchere(ctx) {
  const start = int(ctx.args.at(-1)), name = ctx.args.slice(0, -1).join(' ').toLowerCase();
  const a = acc(ctx), k = (a.items ?? []).findIndex(x => x.toLowerCase() === name);
  if (!start || k < 0) return err(ctx, `\`${ctx.p}enchere objet prix\` (objet de ton inventaire)`);
  const [item] = a.items.splice(k, 1);
  // Objet gardé de côté dans escrow : rendu si le bot redémarre pendant l'enchère (voir recover).
  const held = `enchere-${Date.now()}-${rand(1000, 9999)}`;
  (ctx.client.db.escrow ??= {})[held] = { gid: ctx.gid, ids: [ctx.me], amount: 0, item };
  save(ctx.client);
  let bid = start, who = null;
  const step = () => (who ? bid + Math.max(1, Math.ceil(bid * 0.1)) : bid);
  const body = () => `Lot : **${item}**\n${who ? `Meilleure offre : **${bid}** par <@${who}>` : `Départ : **${bid}**`}`;
  const rows = () => [row(button('bid', `Miser ${step()}`, ButtonStyle.Success))];
  // Envoi refusé : l’objet revient tout de suite.
  const msg = await send(ctx.message, 'Enchère (60 s)', body(), rows()).catch(e => {
    delete ctx.client.db.escrow[held];
    (acc(ctx).items ??= []).push(item);
    save(ctx.client);
    throw e;
  });
  listen(msg, 60000, async i => {
    if (i.user.id === ctx.me) return whisper(i, 'Refusé', "C'est ta vente.");
    if (acc(ctx, i.user.id).wallet < step()) return whisper(i, 'Refusé', 'Pas assez de coins.');
    bid = step(); who = i.user.id;
    await i.update(view('Enchère (60 s)', body(), rows()));
  }, async () => {
    delete ctx.client.db.escrow[held];
    const buyer = who && acc(ctx, who);
    const sold = buyer && buyer.wallet >= bid;
    if (sold) { buyer.wallet -= bid; acc(ctx).wallet += bid; (buyer.items ??= []).push(item); }
    else (acc(ctx).items ??= []).push(item);
    save(ctx.client);
    await msg.edit(view('Enchère terminée', sold ? `<@${who}> remporte **${item}** pour **${nf(bid)}** coins.` : 'Invendu : objet rendu.', []));
  });
}

// ---------- Divers ----------
function coffre(ctx) {
  const cfg = store(ctx, 'chest', { level: 1 });
  if (ctx.args[0]) {
    if (!ctx.hasPerm) return say(ctx, 'Refusé', "Tu n'as pas la permission.");
    cfg.level = Math.min(5, Math.max(1, int(ctx.args[0]))); save(ctx.client);
    return say(ctx, 'Coffre', `Générosité : **${cfg.level}/5**`);
  }
  if (!ready(ctx, 'coffre', 6 * H)) return;
  const n = rand(50, 250) * cfg.level;
  acc(ctx).wallet += n; save(ctx.client);
  return say(ctx, 'Coffre mystère', `Tu trouves **${nf(n)}** coins.`);
}
function bankupgrade(ctx) {
  const a = acc(ctx), lvl = a.bankLevel ?? 0, cost = 10000 * (lvl + 1);
  if (lvl >= 5) return say(ctx, 'Banque', 'Palier maximum.');
  if (ctx.args[0] !== 'oui') return say(ctx, 'Banque', `Palier **${lvl}/5**. Le palier suivant coûte **${cost}** et ajoute 100 000 coins au plafond d'intérêts du livret.\n\`${ctx.p}bankupgrade oui\``);
  if (!pay(ctx, cost)) return;
  a.bankLevel = lvl + 1; save(ctx.client);
  return say(ctx, 'Banque', `Palier **${a.bankLevel}/5**.`);
}
const xp = ctx => {
  const a = acc(ctx, ctx.target?.id ?? ctx.me);
  return say(ctx, 'Expérience', `XP : **${a.xp ?? 0}**\nNiveau : **${Math.floor(Math.sqrt((a.xp ?? 0) / 10))}**`);
};
const casino = ctx => say(ctx, 'Casino', [
  `**Ton portefeuille :** ${nf(acc(ctx).wallet)} coins`, '',
  ...[['slots mise', 'Machine à sous'], ['roulette mise rouge|noir', 'Roulette'], ['blackjack mise', 'Blackjack'], ['dice mise', 'Dés contre le bot'], ['coinflip mise pile|face', 'Pile ou face'],
    ['gift mise', 'Trois cartes, une gagnante'], ['gunfight @membre mise', 'Duel de rapidité'], ['pfc @membre mise', 'Pierre feuille ciseaux'], ['puissance4 @membre mise', 'Puissance 4'], ['duel @membre mise', 'Duel de cartes']]
    .map(([c, d]) => `\`${ctx.p}${c}\` ${d}`),
].join('\n'));
const info = ctx => say(ctx, 'Informations', `Serveur : **${ctx.message.guild.name}**\nPréfixe : \`${ctx.p}\`\nServeurs du bot : **${ctx.client.guilds.cache.size}**\nLatence : **${Math.max(0, Math.round(ctx.client.ws.ping))} ms**\nEn ligne depuis ${stamp(Date.now() - (ctx.client.uptime ?? 0))}`);
const tutoriel = ctx => say(ctx, 'Bien démarrer', `1. \`${ctx.p}daily\` et \`${ctx.p}work\`\n2. \`${ctx.p}dep all\` pour protéger tes coins\n3. \`${ctx.p}shop\` pour acheter des bâtiments\n4. \`${ctx.p}help\` pour tout le reste`);
const changelog = ctx => say(ctx, 'Nouveautés', 'Illégal, crypto, entreprise, tycoon, cartes, enchères, giveaway, villes de team et commandes admin.');
function roleinfo(ctx) {
  const id = ctx.args[0]?.replace(/\D/g, '');
  const r = ctx.message.guild.roles.cache.get(id) ?? ctx.message.guild.roles.cache.find(x => x.name.toLowerCase() === ctx.args.join(' ').toLowerCase());
  if (!r) return err(ctx, 'Rôle introuvable.');
  return say(ctx, 'Rôle', `<@&${r.id}>\nID : ${r.id}\nMembres : **${r.members.size}**\nCouleur : ${r.hexColor}\nCréé ${stamp(r.createdTimestamp)}`);
}

// ---------- Administration ----------
const repost = perm(ctx => {
  const text = ctx.args.join(' ').slice(0, 1800);
  const bloc = new TextDisplayBuilder().setContent(text || '-');
  globalThis.__glowBrut?.(bloc); // texte du gérant, tel quel
  return text ? ctx.message.channel.send({ components: [new ContainerBuilder().addTextDisplayComponents(bloc)], flags: V2, allowedMentions: { parse: [] } }) : err(ctx, `\`${ctx.p}say message\``);
});
const serverprofile = perm(async ctx => {
  const name = ctx.args.join(' ').slice(0, 32);
  if (!name) return err(ctx, `\`${ctx.p}serverprofile pseudo|reset\``);
  const ok = await ctx.message.guild.members.me.setNickname(name === 'reset' ? null : name).then(() => true, () => false);
  return ok ? say(ctx, 'Profil', 'Surnom changé.') : err(ctx, 'Je ne peux pas changer mon surnom.');
});
const eco = perm(ctx => {
  const [action, , raw, where] = ctx.args, n = int(raw);
  const key = where === 'banque' ? 'bank' : 'wallet';
  const target = ctx.args[1]?.replace(/\D/g, '');
  if (!['add', 'remove', 'set'].includes(action) || !/^\d{15,25}$/.test(target ?? '') || !/^\d{1,12}$/.test(raw ?? '')) return err(ctx, `\`${ctx.p}eco add|remove|set @membre montant [poche|banque]\``);
  const a = acc(ctx, target);
  a[key] = action === 'set' ? n : Math.max(0, a[key] + (action === 'add' ? n : -n));
  save(ctx.client);
  return say(ctx, 'Coins', `<@${target}> : poche **${a.wallet}**, banque **${a.bank}**.`);
});
const reset = perm(ctx => {
  const all = ctx.args[0] === 'all';
  if (!all && !ctx.target) return err(ctx, `\`${ctx.p}reset @membre|all\``);
  if (all && !ctx.isOwner) return say(ctx, 'Refusé', 'Réservé aux owners.');
  if (all && ctx.args[1] !== 'confirmer') return err(ctx, `Tout le serveur sera effacé : \`${ctx.p}reset all confirmer\``);
  for (const k of Object.keys(ctx.client.db.users)) if (k === `${ctx.gid}-${ctx.target?.id}` || (all && k.startsWith(`${ctx.gid}-`))) delete ctx.client.db.users[k];
  save(ctx.client);
  return say(ctx, 'Reset', all ? 'Tous les comptes sont remis à zéro.' : `Compte de <@${ctx.target.id}> remis à zéro.`);
});
const setmanager = perm(ctx => {
  if (!ctx.isOwner) return say(ctx, 'Refusé', 'Réservé aux owners.');
  const id = ctx.args[0]?.match(/^<@&(\d+)>$/)?.[1];
  const roles = (ctx.client.db.perms[ctx.gid] ??= []);
  if (!id) return say(ctx, 'Gérants', roles.map(r => `<@&${r}>`).join('\n') || `\`${ctx.p}setmanager @role\``);
  if (!roles.includes(id)) roles.push(id);
  save(ctx.client);
  return say(ctx, 'Gérants', `<@&${id}> peut gérer les coins.`);
});
const logs = perm(ctx => {
  const cfg = store(ctx, 'logs');
  const [raw] = ctx.args;
  if (raw === 'off') delete cfg.channel;
  else if (raw) {
    const id = raw === 'ici' ? ctx.message.channel.id : raw.replace(/\D/g, '');
    if (!ctx.message.guild.channels.cache.has(id)) return err(ctx, 'Salon introuvable.');
    cfg.channel = id;
  }
  save(ctx.client);
  return say(ctx, 'Logs', cfg.channel ? `Salon : <#${cfg.channel}>` : `Désactivés. \`${ctx.p}logs ici\``);
});
const limites = perm(ctx => {
  const cfg = store(ctx, 'limits');
  const [cmd, raw] = ctx.args;
  if (['rob', 'hack', 'braquage'].includes(cmd)) { cfg[cmd] = int(raw); save(ctx.client); }
  return say(ctx, 'Limites par jour', ['rob', 'hack', 'braquage'].map(c => `\`${c}\` : ${cfg[c] || 'illimité'}`).join('\n') + `\n\n\`${ctx.p}limites rob|hack|braquage nombre\``);
});
const config = perm(ctx => say(ctx, 'Configuration', [
  `Préfixe : \`${ctx.p}\``,
  `Gérants : ${(ctx.client.db.perms[ctx.gid] ?? []).map(r => `<@&${r}>`).join(', ') || 'aucun'}`,
  `Logs : ${store(ctx, 'logs').channel ? `<#${store(ctx, 'logs').channel}>` : 'désactivés'}`,
  `Coffre : ${store(ctx, 'chest', { level: 1 }).level}/5`,
  '', `Réglages : \`prefix\`, \`setmanager\`, \`logs\`, \`limites\`, \`coffre\``,
].join('\n')));

// ---------- Équipes ----------
const teamList = ctx => Object.values(store(ctx, 'teams'));
const myTeam = ctx => teams.teamOf(ctx.client, ctx.gid, ctx.me);
const staff = (t, id) => t.owner === id || (t.officers ?? []).includes(id);
const via = sub => ctx => teams.team({ ...ctx, args: [sub, ...ctx.args] });
const allteams = ctx => liste(ctx.message, 'Équipes', teamList(ctx).map(t => `\`${t.id}\` **${t.name}** (${t.members.length})`), 'Aucune équipe.');
const ttop = ctx => say(ctx, 'Top équipes', teamList(ctx).sort((a, b) => b.coins - a.coins).slice(0, 10).map((t, i) => `**${i + 1}.** ${t.name} — ${nf(t.coins)} coins`).join('\n') || 'Aucune équipe.');
function tinfos(ctx) {
  const t = ctx.target ? teams.teamOf(ctx.client, ctx.gid, ctx.target.id) : ctx.args[0] ? teamList(ctx).find(x => x.id === ctx.args[0]) : myTeam(ctx);
  if (!t) return err(ctx, 'Équipe introuvable.');
  return say(ctx, t.name, `${t.desc ? `${t.desc}\n` : ''}ID : \`${t.id}\`\nChef : <@${t.owner}>\nOfficiers : ${(t.officers ?? []).map(i => `<@${i}>`).join(', ') || 'aucun'}\nMembres : ${t.members.map(i => `<@${i}>`).join(', ')}\nBanque : **${t.coins}** · Troupes : **${t.army}**`);
}
function rank(add) {
  return ctx => {
    const t = myTeam(ctx), id = ctx.target?.id;
    if (!t || t.owner !== ctx.me || !t.members.includes(id) || id === ctx.me) return err(ctx, 'Chef seulement, sur un membre de ton équipe.');
    t.officers = (t.officers ?? []).filter(x => x !== id);
    if (add) t.officers.push(id);
    save(ctx.client);
    return say(ctx, t.name, `<@${id}> est ${add ? 'Officier' : 'Membre'}.`);
  };
}
function twith(ctx) {
  const t = myTeam(ctx), n = t ? amountOf(ctx.args[0], t.coins) : 0;
  if (!t || !staff(t, ctx.me) || n <= 0 || n > t.coins) return err(ctx, `Officier ou chef : \`${ctx.p}twith montant\``);
  t.coins -= n; acc(ctx).wallet += n; save(ctx.client);
  return say(ctx, t.name, `Retrait : **${nf(n)}** coins. Banque : **${t.coins}**.`);
}
function tdelete(ctx) {
  const t = myTeam(ctx);
  if (!t || t.owner !== ctx.me) return err(ctx, 'Chef seulement.');
  if (ctx.args[0] !== 'confirmer') return err(ctx, `\`${ctx.p}tdelete confirmer\``);
  acc(ctx).wallet += t.coins;
  delete store(ctx, 'teams')[t.id]; save(ctx.client);
  return say(ctx, 'Équipe', 'Équipe dissoute.');
}
function tedit(ctx) {
  const t = myTeam(ctx), [field, ...rest] = ctx.args, value = clean(rest.join(' '));
  if (!t || t.owner !== ctx.me || !['nom', 'desc'].includes(field) || value.length < 2) return err(ctx, `Chef : \`${ctx.p}tedit nom|desc valeur\``);
  if (field === 'nom' && teamList(ctx).some(x => x.name.toLowerCase() === value.toLowerCase())) return err(ctx, 'Nom pris.');
  t[field === 'nom' ? 'name' : 'desc'] = value; save(ctx.client);
  return say(ctx, 'Équipe', 'Modifié.');
}
const BUILD = { caserne: [5000, '+20 troupes'], hopital: [4000, 'soigne les blessés'], coffrefort: [6000, '+1 cadenas'] };
function teamShop(ctx) {
  const t = myTeam(ctx), item = ctx.args[0]?.toLowerCase();
  if (!t) return err(ctx, "Tu n'as pas d'équipe.");
  if (!Object.hasOwn(BUILD, item ?? '')) return say(ctx, `Ville de ${t.name}`, Object.entries(BUILD).map(([k, [c, d]]) => `\`${k}\` : ${nf(c)} coins, ${d} (acheté ${t.town?.[k] ?? 0} fois)`).join('\n') + `\n\n\`${ctx.p}tbuy nom\``);
  const [cost] = BUILD[item];
  if (!staff(t, ctx.me) || t.coins < cost) return err(ctx, `Officier ou chef, avec **${nf(cost)}** coins en banque d'équipe.`);
  t.coins -= cost; (t.town ??= {})[item] = (t.town[item] ?? 0) + 1;
  if (item === 'caserne') t.army += 20;
  if (item === 'hopital') { t.army += t.wounded; t.wounded = 0; }
  if (item === 'coffrefort') t.locks++;
  save(ctx.client);
  return say(ctx, t.name, `**${cap(item)}** acheté.`);
}

module.exports = {
  braquage: ctx => crime(ctx, { key: 'braquage', job: 'braqueur', secu: 'physique', source: 'bank', rate: 0.05, chance: 0.4, title: 'Braquage' }),
  hack: ctx => crime(ctx, { key: 'hack', job: 'hacker', secu: 'cyber', source: 'crypto', rate: 0.2, chance: 0.45, title: 'Hack' }),
  kill: ctx => crime(ctx, { key: 'kill', job: 'tueur', secu: 'physique', source: 'wallet', rate: 0.15, chance: 0.4, title: 'Contrat' }),
  cambriolage: ctx => crime(ctx, { key: 'cambriolage', secu: 'physique', source: 'wallet', rate: 0.1, chance: 0.4, title: 'Cambriolage' }),
  arrest, shopillegal, securite, pegre, crypto,
  printer: ctx => passive(ctx, 'printers', { rig: [8000, 1], ferme: [35000, 5] }, 'Minage crypto', 'crypto'),
  tycoon: ctx => passive(ctx, 'tycoon', ASSETS, 'Tycoon', 'wallet'),
  entreprise, salaire, recruter, licencier, carddrop, mycards, duel, trade, giveaway: perm(giveaway), enchere,
  coffre, bankupgrade, xp, casino, info, botinfo: info, tutoriel, changelog, roleinfo, say: repost, serverprofile,
  eco, give: perm(ctx => eco({ ...ctx, args: ['add', ctx.args[0], ctx.args[1]] })), reset, setmanager, logs, limites, config, setup: config,
  allteams, ttop, tinfos, tpromote: rank(true), tdemote: rank(false), twith, tdelete, tedit, tbuy: teamShop, ville: teamShop,
  tcreate: via('create'), tleave: via('leave'), tdep: via('dep'), tinvite: via('add'), tkick: via('kick'),
  army: teams.tarmy, attack: teams.tattack,
};
// Hors de la liste : tout ce qui est au-dessus devient une commande.
Object.defineProperty(module.exports, 'resume', { value: resume });
