// La boutique et la mise à jour : des dates, de l'argent et des redémarrages.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Collection, PermissionsBitField } = require('discord.js');
const { ROOT, bots, copieBot, copieManager, texte } = require('./outils');

test('ajouter des mois ne dépasse jamais la fin du mois', () => {
  const { addMonths } = require('../utils/dates');
  const jour = (s, n) => { const d = new Date(addMonths(new Date(s).getTime(), n)); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  assert.equal(jour('2027-01-31T12:00:00', 1), '2027-2-28');
  assert.equal(jour('2028-01-31T12:00:00', 1), '2028-2-29');
  assert.equal(jour('2027-12-15T12:00:00', 1), '2028-1-15');
  assert.equal(jour('2027-03-31T12:00:00', -1), '2027-2-28');
});

test('une commande jamais payée est rappelée une fois, puis annulée', async () => {
  const dir = copieManager();
  const { data } = require(path.join(dir, 'utils/db.js')), orders = require(path.join(dir, 'utils/orders.js'));
  const H = 3600000, now = Date.now(), sent = [];
  const client = { users: { cache: new Map(), fetch: async id => ({ id, send: async p => { sent.push([id, texte(p)]); return {}; } }) }, channels: { cache: new Map(), fetch: async () => null } };
  data.orders = [
    { id: 1, userId: 'a', status: 'awaiting_payment', createdAt: now - 25 * H, items: [], total: 5 },
    { id: 2, userId: 'b', status: 'awaiting_payment', createdAt: now - 2 * H, items: [], total: 5 },
    { id: 3, userId: 'c', status: 'awaiting_payment', createdAt: now - 60 * 24 * H, items: [], total: 5 },
  ];
  await orders.tick(client, now); await orders.tick(client, now);
  assert.deepEqual(sent.map(s => s[0]), ['a'], 'un seul message, et rien pour une vieille commande');
  assert.deepEqual(data.orders.map(o => o.status), ['awaiting_payment', 'awaiting_payment', 'abandoned']);
});

test('le bouton « Mettre à jour » n’est que sous le code de la branche suivie', () => {
  const dir = copieManager();
  const { buildEventPanel } = require(path.join(dir, 'utils/githublog.js'));
  const push = branche => texte(buildEventPanel({ id: '1', type: 'PushEvent', created_at: new Date().toISOString(), payload: { ref: `refs/heads/${branche}`, head: 'abcdef1234567' } }).payload);
  assert.match(push('main'), /\[Mettre à jour\]/);
  assert.doesNotMatch(push('claude/essai'), /\[Mettre à jour\]/);
});

test('chaque mise à jour est annoncée aux clients, dans le format de Mélanie, sans rien de technique', async () => {
  const dir = copieManager({ ownerIds: ['1'] }), maj = require(path.join(dir, 'utils/maj.js')), SALON = '1585065921628864644', ROLE = '1582773516674269224';
  const envois = [], messages = new Collection(), vrai = Date.now;
  const poser = p => { const m = { id: `${700 + messages.size}`, url: `lien${messages.size}`, content: p.content || '', components: p.components || [], edits: [], edit: async q => { m.edits.push(q); m.components = q.components; } }; messages.set(m.id, m); return m; };
  const channel = { id: SALON, guild: { roles: { cache: new Collection([[ROLE, { mentionable: true }]]) }, members: { me: {} } }, messages: { fetch: async q => { if (typeof q !== 'string') return messages; if (!messages.has(q)) throw Object.assign(new Error('x'), { code: 10008 }); return messages.get(q); } }, send: async p => { envois.push(p); return poser(p); } };
  const client = { channels: { cache: new Collection([[SALON, channel]]) } };
  // Un faux GitHub : les commits sont numérotés a1, a2… du plus ancien au plus récent.
  const commits = [], demandes = [];
  const pousse = (...m) => { for (const message of m) commits.push({ sha: `a${commits.length + 1}`, commit: { message } }); return `a${commits.length}`; };
  require(path.join(dir, 'utils/githublog.js')).githubGet = async url => {
    demandes.push(url);
    const c = /^\/compare\/a(\d+)\.\.\.a(\d+)/.exec(url), l = /^\/commits\?sha=a(\d+)/.exec(url);
    return { status: 200, json: c ? { commits: commits.slice(+c[1], +c[2]) } : commits.slice(0, +l[1]).reverse() };
  };
  const signe = '\n\nCo-Authored-By: Claude <x@y.z>\nClaude-Session: https://exemple.fr/x';
  pousse('Gestion : très vieux changement');
  let sha = pousse(`Manager : annonce\n\nVersion : 1.0.4\n\nFixs :\n- Gestion : l’XP bloquait\n  tout le serveur\n\nAjouts :\n- Tous les bots : tout est en container${signe}`, 'Merge pull request #1 from x\n\nManager : annonce');
  const fait = await maj.start(client).then(() => maj.announce(sha));
  assert.match(fait.text, /UPDATE 1\.0\.4 postée : lien0/);
  assert.equal(texte(envois[0]).replace(/<t:\d+:D>/, '<date>').replace(/\n+/g, '\n'), ['# `UPDATE: 1.0.4` | <date>', '## Fixs :', '> **Gestion** : l’XP bloquait tout le serveur', '## Ajouts :', '> **Tous les bots** : tout est en container', '## Retraits :', '> Aucune commande supprimée.', `-# Mention : <@&${ROLE}>`, '-# Sur l’ensemble des bots'].join('\n'));
  assert.deepEqual(envois[0].allowedMentions, { parse: [], roles: [ROLE] });
  assert.equal(envois[0].components[0].toJSON().accent_color, undefined);
  assert.equal(await maj.announce(sha), null, 'le même code n’est annoncé qu’une fois');
  // Juste après : la même annonce est complétée, sans mentionner personne une deuxième fois.
  sha = pousse('Gestion : +perm affiche tout', 'Gestion : +perm affiche les rôles', 'Gestion : +perm affiche les rôles par permission', 'Giveaway : bouton Participer plus fiable', 'Bots perso : retrait de la commande support', 'Gestion : +helpall appelle renderPerm',
    'Gestion : restaurer catalog.js (envoi tronqué)', 'Applis : nouvelle adresse du manager (193.70.34.25:20122)', 'Manager : /compensation pour tous les bots', 'Raid : nouvelle commande', 'Add files via upload', 'Gestion : corrige le vocal (ui.get n’existe pas)', 'Gestion : nouvelle faille corrigée');
  assert.match((await maj.announce(sha)).text, /UPDATE 1\.0\.4 complétée/);
  assert.equal(envois.length, 1);
  const lu = texte(messages.first().edits[0]);
  for (const x of [/Fixs :[^#]*bouton Participer plus fiable[^#]*\*\*Gestion\*\* : corrige le vocal\n/, /Ajouts :[^#]*`\+perm` affiche les rôles par permission/, /Retraits :\n> \*\*Bots perso\*\* : retrait de la commande support/]) assert.match(lu, x);
  assert.doesNotMatch(lu, /renderPerm|catalog|193\.70|compensation|Raid|upload|faille|affiche les rôles\n|ui\.get/);
  assert.deepEqual(messages.first().edits[0].allowedMentions, { parse: [] });
  // Rien pour les clients : pas de message, et ces commits ne reviennent pas plus tard.
  sha = pousse('Essais : plus rapides', 'Manager : /duree', 'Socle de Tribunal et Games : réglages', 'Divers\n\nAjouts :\n- Tribunal : nouvelle carte');
  assert.equal(await maj.announce(sha), null);
  // Plus tard : une nouvelle annonce, au numéro qui suit le plus grand du salon, même écrit à la main.
  poser({ content: '# `UPDATE: 1.0.9` |' });
  try {
    Date.now = () => vrai() + 4 * 3600e3;
    sha = pousse('Shield : nouvelle commande', 'Revert "Shield : nouvelle commande"', `Stats, Shield : deux choses\n\nAjouts :\n- Stats : S?fond avec le token ghp_${'a'.repeat(30)}\n- Stats : S?fond change le fond\n- Shield : /setup règle tout${signe}`);
    assert.match((await maj.announce(sha)).text, /UPDATE 1\.1\.0 postée/);
  } finally { Date.now = vrai; }
  assert.match(texte(envois[1]), /UPDATE: 1\.1\.0[\s\S]*`S\?fond` change le fond\n> \*\*Shield\*\* : `\/setup` règle tout[\s\S]*Sur Stats et Shield$/);
  assert.doesNotMatch(texte(envois[1]), /ghp_|nouvelle commande/);
  // GitHub ou Discord en panne : rien n'est perdu, l'annonce part la fois d'après.
  sha = pousse('Gestion : +essaiperdu arrive');
  const warn = console.warn; console.warn = () => {};
  client.channels.cache.clear(); client.channels.fetch = async () => { throw new Error('Missing Access'); };
  assert.match(maj.line(await maj.announce(sha)), /pas postée, je ne vois pas le salon/);
  console.warn = warn; client.channels.cache.set(SALON, channel);
  assert.match(maj.line(await maj.announce(sha)), /\*\*Annonce :\*\* UPDATE 1\.1/);
  // Une annonce énorme reste dans les limites de Discord.
  sha = pousse(`Gestion : gros lot\n\nVersion : 1.2.0\nAjouts :\n${Array.from({ length: 90 }, (_, k) => `- Gestion : nouveauté ${k} ${'x'.repeat(60)}`).join('\n')}`);
  await maj.announce(sha);
  assert.ok(texte(envois.at(-1)).length <= 4000); assert.match(texte(envois.at(-1)), /UPDATE: 1\.2\.0[\s\S]*> Et \d+ de plus\.[\s\S]*Aucune commande supprimée/);
});

test('/maj : un owner écrit ou modifie une annonce à la main', async () => {
  const dir = copieManager({ ownerIds: ['1'] }), maj = require(path.join(dir, 'utils/maj.js')), fait = [], vus = [];
  const message = { id: '5', url: 'lien', edit: async p => fait.push(['edit', texte(p)]) };
  const channel = { id: '1585065921628864644', guild: { roles: { cache: new Collection() }, members: { me: {} } }, permissionsFor: () => new PermissionsBitField(0n), messages: { fetch: async q => (typeof q === 'string' ? message : new Collection()) }, send: async p => { fait.push(['send', texte(p)]); return message; } };
  const client = { channels: { cache: new Collection([[channel.id, channel]]) } };
  const i = (id, modifier = null, champs = {}) => ({ user: { id }, client, options: { getBoolean: () => modifier }, fields: { getTextInputValue: k => champs[k] || '' }, reply: async p => vus.push(texte(p)), showModal: async m => vus.push(m.toJSON()), deferReply: async () => {}, editReply: async p => vus.push(texte(p)) });
  await maj.command(i('42')); assert.match(vus.pop(), /réservée aux owners/);
  await maj.command(i('1', true)); assert.match(vus.pop(), /Aucune annonce à modifier/);
  await maj.command(i('1')); assert.equal(vus.pop().components.length, 4);
  await maj.submit(i('1', null, {}), 'new'); assert.match(vus.pop(), /au moins une ligne/);
  await maj.submit(i('1', null, { fixs: 'bug avec l’xp\n\n- Gestion : autre bug', bots: 'gestion, shield' }), 'new');
  assert.match(vus.pop(), /UPDATE 1\.0\.4 postée[\s\S]*Mentionner @everyone/, 'sans la permission, le rôle n’est pas prévenu : on le dit');
  assert.match(fait[0][1], /> bug avec l’xp\n> \*\*Gestion\*\* : autre bug[\s\S]*Sur Gestion et Shield$/);
  await maj.command(i('1', true));
  assert.match(JSON.stringify(vus.pop()), /Modifier l’annonce 1\.0\.4.*bug avec l’xp/);
  await maj.submit(i('1', null, { ajouts: 'Tout est en container' }), 'edit');
  assert.match(vus.pop(), /UPDATE 1\.0\.4 modifiée/);
  assert.match(fait[1][1], /Aucun bug corrigé cette fois[\s\S]*> Tout est en container[\s\S]*Sur l’ensemble des bots/);
  await maj.submit(i('42', null, { ajouts: 'intrus' }), 'new'); assert.equal(fait.length, 2);
});

test('la mise à jour est réservée aux owners et jamais lancée deux fois', async () => {
  const dir = copieManager();
  const sync = require(path.join(dir, 'utils/sync.js'));
  const seen = [];
  const i = id => ({ user: { id }, reply: async p => seen.push(texte(p)), deferReply: async () => seen.push('lancée') });
  await sync.reply(i('42'), 'essai');
  assert.match(seen[0], /réservée aux owners/);
  assert.equal(sync.night(Date.parse('2027-01-05T04:10:00Z')), false, 'la nuit : désactivée par défaut');
});

test('un lien d’image Discord périmé perd sa signature, les autres liens restent', () => {
  const { repair } = require('../utils/images');
  const base = 'https://cdn.discordapp.com/attachments/1/2/a.png', ex = t => `${base}?ex=${Math.floor(t / 1000).toString(16)}&is=1&hm=2`;
  const bon = ex(Date.now() + 12 * 3600000);
  const body = { content: ex(1e12), components: [{ media: { url: ex(1e12) } }, { media: { url: bon } }, { media: { url: 'https://exemple.fr/a.png?ex=1' } }] };
  const texteAvant = body.content;
  repair(body);
  assert.deepEqual(body.components.map(c => c.media.url), [base, bon, 'https://exemple.fr/a.png?ex=1']);
  assert.equal(body.content, texteAvant, 'le texte des messages ne change pas');
});

// Un faux serveur : le bot peut écrire dans « general », pas dans « logs », et son rôle est en position 5.
function serveur() {
  const id = '100000000000000005';
  const salon = (n, name, perm) => [n, { id: n, name, type: 0, rawPosition: 1, isTextBased: () => true, permissionsFor: () => new PermissionsBitField(perm) }];
  const role = (n, name, position) => [n, { id: n, name, position, rawPosition: position, managed: false, hexColor: '#000000' }];
  return {
    id, name: 'Serveur', memberCount: 3, client: { ws: { ping: 40 } },
    channels: { cache: new Collection([salon('200000000000000011', 'general', PermissionsBitField.All), salon('200000000000000012', 'logs', 0n)]) },
    roles: { cache: new Collection([role(id, '@everyone', 0), role('300000000000000021', 'Membre', 2), role('300000000000000022', 'Haut', 9)]), everyone: { id } },
    emojis: { cache: new Collection() },
    members: { cache: new Collection(), me: { permissions: new PermissionsBitField(PermissionsBitField.All & ~8n & ~PermissionsBitField.Flags.BanMembers), roles: { highest: { id: '9', position: 5 }, botRole: { id: '9', name: 'Bot' } } } },
  };
}

test('un bot qui arrive sur un serveur prévient son propriétaire, une seule personne', async () => {
  const { EventEmitter } = require('events');
  const dir = copieManager(), sent = [];
  const client = Object.assign(new EventEmitter(), { commands: new Map([['help', {}]]), users: { fetch: async id => ({ send: async p => sent.push([id, texte(p)]) }) } });
  require(path.join(dir, 'utils/arrivee.js')).welcome(client, { product: 'Shield', name: 'Mon Shield', ownerId: '400000000000000001' }, copieBot('Shield'));
  client.emit('guildCreate', serveur());
  await new Promise(setImmediate);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], '400000000000000001');
  assert.match(sent[0][1], /Mon Shield est arrivé sur Serveur/);
  assert.match(sent[0][1], /Bannir des membres/);
});

test('une action ratée dit pourquoi, et « réfléchit… » ne reste jamais affiché', async () => {
  const { why, answer } = require('../utils/explain');
  const refus = (method, url, json) => ({ code: 50013, method, url: `https://discord.com/api/v10${url}`, requestBody: { json } });
  assert.match(why(refus('PUT', '/guilds/1/bans/2')), /Bannir des membres.*trop bas/);
  assert.match(why(refus('PATCH', '/guilds/1/members/2', { communication_disabled_until: 'x' })), /Exclure temporairement/);
  assert.match(why(refus('POST', '/channels/1/messages', {})), /« Envoyer des messages »\.$/);
  assert.match(why({ code: 50007 }), /messages privés/);
  assert.equal(why(new Error('x is not a function')), null, 'jamais de texte technique au client');
  const essai = async etat => {
    const fait = [];
    await answer({ isRepliable: () => true, ...etat, reply: async () => fait.push('reply'), editReply: async () => fait.push('editReply'), followUp: async () => fait.push('followUp') }, new Error('x'));
    return fait.join();
  };
  assert.equal(await essai({ deferred: false, ephemeral: null }), 'reply');
  assert.equal(await essai({ deferred: true, ephemeral: false }), 'editReply');
  assert.equal(await essai({ deferred: true, ephemeral: null }), 'followUp', 'un panneau n’est pas effacé par l’erreur');
  assert.equal(await essai({ deferred: false, replied: true }), '');
});

test('la page de réglages s’ouvre pour chaque bot', () => {
  const dir = copieManager(), guild = serveur();
  guild.client.db = { users: {}, guilds: {} }; // la base de Coin et de Blacklist, gardée sur le client
  const runner = require(path.join(dir, 'utils/runner.js')), reglages = require(path.join(dir, 'utils/botsettings.js'));
  const rates = [];
  for (const produit of bots()) {
    const bot = copieBot(produit, {}, dir), sub = { id: 1, product: produit, name: produit, ownerId: '1' };
    if (!reglages.hasGuildSettings(sub)) continue;
    runner.dirOf = () => bot;
    runner.get = () => ({ user: { username: produit }, guilds: { cache: new Collection([[guild.id, guild]]) } });
    try { reglages.getGuildSettings(sub, runner, guild.id); } catch (e) { rates.push(`${produit} : ${e.message}`); }
  }
  assert.deepEqual(rates, []);
});

test('un préfixe avec une majuscule marche pour owner, et celui du serveur passe avant', async () => {
  const { EventEmitter } = require('events');
  const dir = copieManager(), guild = serveur(), sent = [];
  const owners = require(path.join(dir, 'utils/botowners.js'));
  const lance = (produit, config) => {
    const bot = copieBot(produit, config), client = new EventEmitter();
    owners.attachPrefix(client, { id: 1, product: produit, name: produit, ownerId: '1' }, bot);
    const dit = async content => { sent.length = 0; client.emit('messageCreate', { guild, content, author: { id: '1' }, channel: { send: async p => sent.push(texte(p)) } }); await new Promise(setImmediate); return sent.join(); };
    return { bot, dit };
  };
  const stats = lance('Stats', { prefix: 'S?' });
  assert.match(await stats.dit('S?owner list'), /owner/i);
  assert.match(await stats.dit('s?owner list'), /owner/i);
  assert.equal(await stats.dit('+owner list'), '');
  const v4 = lance('Gestion V4', { prefix: '+' });
  require(path.join(v4.bot, 'src/settings.js')).setPrefix(guild.id, '&');
  assert.match(await v4.dit('&owner list'), /owner/i);
  assert.equal(await v4.dit('+owner list'), '');
});

test('+oo : les owners du manager voient et écrivent partout, sans rôle, et « oo off » remet tout comme avant', async () => {
  const { EventEmitter } = require('events');
  const A = '400000000000000001', B = '400000000000000002', dir = copieManager({ ownerIds: [A, B, '400000000000000009'] });
  const oo = require(path.join(dir, 'utils/oo.js')), F = PermissionsBitField.Flags, rest = [], sent = [];
  const guild = { id: '100000000000000005', roles: { cache: new Collection() }, channels: { cache: new Collection() }, client: { rest: { delete: async r => rest.push(['DELETE', r]), put: async (r, o) => rest.push(['PUT', r, o.body]) } } };
  guild.members = { me: { permissions: new PermissionsBitField(PermissionsBitField.All) }, fetch: async ({ user }) => new Collection(user.filter(x => x !== '400000000000000009').map(x => [x, { id: x }])) };
  const salon = (id, droits = PermissionsBitField.All, avant = []) => {
    const cache = new Collection(avant.map(([k, allow, deny]) => [k, { allow: new PermissionsBitField(allow), deny: new PermissionsBitField(deny) }]));
    const c = { id, guild, permissionsFor: () => new PermissionsBitField(droits), permissionOverwrites: { cache, edit: async (k, p, o) => { assert.equal(o.type, 1, 'une personne, pas un rôle'); cache.set(k, { allow: new PermissionsBitField(Object.keys(p).filter(n => p[n])), deny: new PermissionsBitField() }); } } };
    guild.channels.cache.set(id, c);
    return c;
  };
  const general = salon('200000000000000011'), prive = salon('200000000000000012', PermissionsBitField.All, [[B, 0n, F.ViewChannel]]), ferme = salon('200000000000000013', 0n);
  const client = new EventEmitter();
  oo.attach(client, { product: 'Gestion' }, copieBot('Gestion'));
  let n = 0;
  const dit = async (content, id = A) => {
    sent.length = 0;
    client.emit('messageCreate', { id: String(++n), guild, content, author: { id }, channel: { send: async p => { sent.push(texte(p)); return { edit: async q => sent.push(texte(q)) }; } } });
    for (let k = 0; k < 20; k++) await new Promise(setImmediate);
    return sent[sent.length - 1] || '';
  };
  assert.equal(await dit('+oo', '400000000000000008'), '', 'un owner du bot seulement, ou un membre : rien');
  assert.equal(await dit('zoo'), '');
  const dit1 = await dit('+Oo');
  assert.match(dit1, /2\/3/);
  assert.match(dit1, /200000000000000013/, 'le salon refusé est nommé');
  for (const c of [general, prive]) for (const id of [A, B]) assert.ok(c.permissionOverwrites.cache.get(id).allow.has([F.ViewChannel, F.SendMessages, F.Connect, F.Speak]));
  assert.equal(ferme.permissionOverwrites.cache.size, 0);
  // Un salon créé ensuite est ouvert aussi.
  const neuf = salon('200000000000000014');
  client.emit('channelCreate', neuf);
  for (let k = 0; k < 20; k++) await new Promise(setImmediate);
  assert.ok(neuf.permissionOverwrites.cache.get(A).allow.has(F.SendMessages));
  // Tout revient comme avant : ce qui existait est remis, le reste est enlevé.
  assert.match(await dit('+oo off'), /3 salons.*comme avant/);
  assert.equal(rest.filter(r => r[0] === 'DELETE').length, 5);
  assert.deepEqual(rest.filter(r => r[0] === 'PUT'), [['PUT', `/channels/${prive.id}/permissions/${B}`, { type: 1, allow: '0', deny: String(F.ViewChannel) }]]);
  const apres = salon('200000000000000015');
  client.emit('channelCreate', apres);
  for (let k = 0; k < 20; k++) await new Promise(setImmediate);
  assert.equal(apres.permissionOverwrites.cache.size, 0, 'après « off », plus rien ne s’ouvre tout seul');
});

test('une copie de bot à moitié à jour est réparée au lieu de rester éteinte', () => {
  const dir = copieManager(), bot = path.join(dir, 'bots/Essai'), copie = path.join(dir, 'Buyer/7');
  const ecrit = (d, f, t) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); };
  ecrit(bot, 'product.json', '{"defaults":{}}');
  ecrit(bot, 'src/liste.js', "module.exports = { neuf: { name: 'neuf' } };");
  ecrit(bot, 'commands/neuf.js', "module.exports = { data: { name: require('../src/liste').neuf.name }, execute() {} };");
  // L'ancienne copie : la nouvelle commande est là, mais pas le fichier dont elle a besoin.
  ecrit(copie, 'product.json', '{"defaults":{}}');
  ecrit(copie, 'src/liste.js', 'module.exports = {};');
  ecrit(copie, 'commands/neuf.js', fs.readFileSync(path.join(bot, 'commands/neuf.js'), 'utf8'));
  ecrit(copie, 'data/db.json', '{"garde":true}');
  const runner = require(path.join(dir, 'utils/runner.js')), sub = { id: 7, product: 'Essai', token: 'x', ownerId: '1' };
  assert.deepEqual([...runner.loadOrRepair(sub, copie).commands.keys()], ['neuf']);
  assert.equal(fs.readFileSync(path.join(copie, 'data/db.json'), 'utf8'), '{"garde":true}');
  // Si le bot lui-même est cassé, l'erreur reste visible.
  ecrit(bot, 'src/liste.js', 'module.exports = {};'); ecrit(copie, 'src/liste.js', 'module.exports = {};');
  assert.throws(() => runner.loadOrRepair(sub, copie), /name/);
});

test('/duree change la fin d’un bot, pour les owners et le rôle du staff seulement', async () => {
  const dir = copieManager({ staffRoleId: '500000000000000001' }), DAY = 86400000;
  const { data } = require(path.join(dir, 'utils/db.js')), cmd = require(path.join(dir, 'commands/duree.js'));
  const sub = { id: 7, product: 'Shield', name: 'Mon Shield', ownerId: '400000000000000001', token: 'x', expiresAt: Date.now() + 10 * DAY, reminded3: true, reminded1: true };
  data.subs = [sub];
  const lance = async (user, action, temps, roles = []) => {
    const out = { dit: '', mp: '' };
    await cmd.execute({
      user: { id: user, username: 'u' }, member: { roles: { cache: new Map(roles.map(r => [r, 1])) }, permissions: { has: () => true } },
      options: { getInteger: () => 7, getString: n => ({ action, temps, raison: 'geste' })[n] },
      reply: async p => { out.dit = texte(p); }, client: { users: { fetch: async () => ({ send: async p => { out.mp = texte(p); } }) } },
    });
    await new Promise(setImmediate);
    return out;
  };
  const jours = () => Math.round((sub.expiresAt - Date.now()) / DAY);
  // « Gérer le serveur » ne donne pas le droit : un client l'a chez lui.
  assert.match((await lance('9', 'add', '1 an')).dit, /réservée au staff/);
  assert.equal(jours(), 10);
  const r = await lance('9', 'add', '20j', ['500000000000000001']);
  assert.equal(jours(), 30);
  assert.equal(sub.reminded3 || sub.reminded1, false);
  assert.match(r.dit, /20 jours\*\* ajouté[\s\S]*geste/);
  assert.match(r.mp, /n°7[\s\S]*geste/);
  await lance('1', 'remove', '25j');
  assert.equal(jours(), 5);
  // Retirer plus que ce qui reste ferait expirer le bot et effacerait son token : refusé.
  assert.match((await lance('1', 'remove', '3 mois')).dit, /Impossible/);
  assert.equal(jours(), 5);
  await lance('1', 'set', '2 semaines');
  assert.equal(jours(), 14);
  Object.assign(sub, { expired: true, expiresAt: Date.now() - DAY, token: null });
  assert.match((await lance('1', 'add', '7j')).dit, /changetoken/);
  assert.equal(jours(), 7);
  assert.equal(sub.expired, false);
});

test('/compensation ajoute des jours à tous les bots et relance ceux qui avaient expiré', async () => {
  const dir = copieManager(), DAY = 86400000;
  const { data } = require(path.join(dir, 'utils/db.js')), cmd = require(path.join(dir, 'commands/compensation.js'));
  const now = Date.now();
  const actif = { id: 1, product: 'Shield', ownerId: 'a', token: 'x', expiresAt: now + 10 * DAY, reminded3: true };
  const expire = { id: 2, product: 'Gestion', ownerId: 'b', token: null, expiresAt: now - 2 * DAY, expired: true };
  const ancien = { id: 3, product: 'Gestion', ownerId: 'c', token: 'y', expiresAt: now - DAY, expired: true };
  const suspendu = { id: 4, product: 'Shield', ownerId: 'd', token: 'z', expiresAt: now - DAY, expired: true, disabled: true, suspended: true };
  data.subs = [actif, expire, ancien, suspendu];
  const runner = require(path.join(dir, 'utils/runner.js')), lances = [];
  runner.start = async s => { lances.push(s.id); return { ok: true }; };
  const lance = async user => {
    let rep = '';
    await cmd.execute({ user: { id: user, username: 'u' }, options: { getInteger: () => 5 }, reply: async p => { rep = texte(p); } });
    return rep;
  };
  const jours = s => Math.round((s.expiresAt - now) / DAY);
  assert.match(await lance('9'), /réservée aux owners/);
  assert.equal(jours(actif), 10, 'rien ne change pour un non-owner');
  const rep = await lance('1');
  assert.equal(jours(actif), 15, 'les jours s’ajoutent à la date de fin');
  assert.equal(jours(expire), 5, 'un bot expiré repart d’aujourd’hui');
  assert.equal(jours(ancien), 5);
  assert.equal(jours(suspendu), 5);
  assert.deepEqual([actif.expired, expire.expired, ancien.expired, actif.reminded3], [false, false, false, false]);
  assert.deepEqual(lances, [3], 'seul le bot expiré avec un token et non suspendu est relancé');
  assert.match(rep, /5 jours[^]*\*\*4\*\* bots[^]*Bots relancés :\*\* 1[^]*Bots expirés à reconnecter :\*\* 1/);
});

// Une petite scène à plusieurs bots : chacun lit les messages du même serveur, comme en vrai.
function scene(produits) {
  const { EventEmitter } = require('events');
  const dir = copieManager({ ownerIds: ['900000000000000009'] }), guild = serveur(), sent = [];
  // Les minuteries lancées par les bots ne doivent pas garder l'essai ouvert.
  if (!setInterval.essai) { const vrai = globalThis.setInterval; globalThis.setInterval = Object.assign((...a) => vrai(...a).unref(), { essai: true }); }
  guild.ownerId = '900000000000000001';
  guild.members.fetch = async id => guild.members.cache.get(String(id?.user || id));
  const conf = require(path.join(dir, 'utils/guildconf.js'));
  const channel = { ...guild.channels.cache.first(), guild, permissionsFor: () => new PermissionsBitField(PermissionsBitField.All), sendTyping: async () => {}, send: async p => { sent.push(typeof p === 'string' ? p : texte(p) || p.content || ''); return { edit: async () => {}, delete: async () => {} }; } };
  const bot = (produit, k, ownerId, config) => {
    const d = copieBot(produit, { ownerId, ...config }, dir), client = new EventEmitter(), sub = { id: k + 1, product: produit, name: produit, ownerId };
    Object.assign(client, { isReady: () => true, user: { id: `80000000000000000${k}`, username: produit, displayAvatarURL: () => 'https://exemple.fr/a.png' }, guilds: { cache: new Collection([[guild.id, guild]]) }, users: { fetch: async id => ({ id }) }, commands: new Collection() });
    conf.attach(client, sub, d);
    for (const f of fs.readdirSync(path.join(d, 'commands'))) for (const c of [require(path.join(d, 'commands', f))].flat()) client.commands.set(c.data?.name || c.name, c);
    return { d, client, sub };
  };
  const all = Object.fromEntries(produits.map(([p, ownerId = '900000000000000001', config], k) => [p, bot(p, k, ownerId, config)]));
  const membre = (id, ...r) => { const m = { id, guild, user: { id, username: `m${id.slice(-1)}`, bot: false, displayAvatarURL: () => 'https://exemple.fr/a.png' }, permissions: new PermissionsBitField(0n), roles: { cache: new Collection(r.map(x => [x, guild.roles.cache.get(x)])), highest: { position: 1 } } }; guild.members.cache.set(id, m); return m; };
  const dit = async (m, content) => {
    sent.length = 0;
    for (const { d, client } of Object.values(all)) {
      const message = { id: '1', guild, guildId: guild.id, channel, channelId: channel.id, content, author: m.user, member: m, client, createdTimestamp: Date.now(), attachments: new Collection(), mentions: { users: new Collection(), members: new Collection(), roles: new Collection() }, inGuild: () => true, reply: async p => channel.send(p), delete: async () => {} };
      await require(path.join(d, 'events/messageCreate.js')).execute(message, client);
    }
    return sent.join('\n');
  };
  return { dir, guild, all, membre, dit, permbots: require(path.join(dir, 'utils/permbots.js')) };
}

test('Gestion ouvre les commandes d’un autre bot à une de ses perms, et seul un owner de ce bot peut le faire', async () => {
  const s = scene([['Gestion', undefined, { prefix: '+' }], ['Sanction', undefined, { prefix: '-' }]]);
  const chef = s.membre('900000000000000001'), staff = s.membre('900000000000000002', '300000000000000021'), autre = s.membre('900000000000000003');
  const avant = await s.dit(staff, '-absence vacances');
  assert.match(avant, /Permission insuffisante/, 'sans réglage, les règles du bot');
  await s.dit(chef, '+setperm perm 1 <@&300000000000000021>');
  assert.match(await s.dit(chef, '+change -absence 1'), /-absence.*Sanction.*Perm 1/);
  assert.match(await s.dit(staff, '-absence vacances'), /Absence enregistrée/);
  assert.match(await s.dit(autre, '-absence vacances'), /demande la \*\*Perm 1\*\*/);
  assert.match(await s.dit(staff, '-banlist'), /Permission insuffisante/, 'rien de plus que la commande donnée');
  // Un rôle ou un membre précis, puis retour aux règles du bot.
  await s.dit(chef, '+change -absence <@900000000000000003>');
  assert.match(await s.dit(autre, '-absence vacances'), /Absence enregistrée/);
  s.guild.client = s.all.Gestion.client;
  assert.match(texte(require(path.join(s.all.Gestion.d, 'src/permissions.js')).renderHelpAll(s.guild, chef.id, '1')), /-absence \(Sanction\)/);
  await s.dit(chef, '+resetperm all');
  assert.match(await s.dit(staff, '-absence vacances'), /Permission insuffisante/);
  // Donner des droits dans Sanction ne se règle pas d'ici, et une faute de frappe est dite.
  assert.match(await s.dit(chef, '+change -setperm 1'), /Aucun de tes bots/);
  assert.match(await s.dit(chef, '+change ban 2'), /ban/);
  assert.match(await s.dit(chef, '+change -all 1'), /une par une.*rank/s);
  assert.match(await s.dit(staff, '-rank <@900000000000000003>'), /Perm 6/, 'monter en grade ne s’ouvre pas avec « all »');
  await s.dit(chef, '+unchange -all 1');
  assert.equal(s.permbots.change({ client: s.all.Gestion.client, guild: s.guild, userId: '900000000000000003', raw: '-absence', level: 0 }).ok, false);
  // Sans Gestion en ligne, le bot reprend ses règles.
  await s.dit(chef, '+change absence 0');
  assert.match(await s.dit(staff, '-absence vacances'), /Absence enregistrée/);
  s.permbots.forget(s.all.Gestion.sub.id);
  assert.match(await s.dit(staff, '-absence vacances'), /Permission insuffisante/);
});

test('aucun bot n’envoie de message de support, et plus aucun ne donne le lien du serveur', () => {
  const runner = fs.readFileSync(path.join(ROOT, 'utils/runner.js'), 'utf8');
  assert.doesNotMatch(runner, /supportNotice|sendSupportOnce|glowbots/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'commands/support.js')), 'manager : commande support retirée');
  for (const bot of fs.readdirSync(path.join(ROOT, 'bots'))) {
    if (['Raid', 'Dmall', 'Everyone', 'Boost', 'Manager'].includes(bot)) continue;
    for (const f of fs.readdirSync(path.join(ROOT, 'bots', bot), { recursive: true })) {
      if (!f.endsWith('.js') || f.includes('node_modules')) continue;
      assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'bots', bot, f), 'utf8'), /discord\.gg\/glowbots|supportNotice|SUPPORT_URL/, `${bot}/${f}`);
      assert.ok(!/(^|[\\/])commands[\\/]support\.js$/.test(f), `${bot} : commande support retirée`);
    }
  }
});

test('Gestion : +permmode setup force les permissions setup, même pour Administrateur et Gérer les rôles', async () => {
  const s = scene([['Gestion', undefined, { prefix: '+' }]]);
  const chef = s.membre('900000000000000001');
  const roleMembre = '300000000000000021', roleHaut = '300000000000000022';
  const admin = s.membre('900000000000000002');
  admin.permissions = new PermissionsBitField(PermissionsBitField.Flags.Administrator | PermissionsBitField.Flags.ManageRoles);
  const staff = s.membre('900000000000000003', roleMembre);
  assert.match(await s.dit(chef, '+permmode'), /permissions Discord/);
  assert.match(await s.dit(chef, '+permmode setup'), /permissions setup/);
  // Même avec Administrateur et Gérer les rôles, rien ne passe sans niveau setup.
  assert.match(await s.dit(admin, '+change ban 2'), /pas la permission/);
  assert.match(await s.dit(admin, `+dogrole add <@&${roleHaut}>`), /pas la permission/);
  // Une commande sans niveau reste fermée, même à Perm 1. Ouverte à Perm 1, elle marche et les contrôles Discord internes sont ignorés.
  assert.match(await s.dit(chef, `+setperm perm 1 <@&${roleMembre}>`), /Perm1/);
  assert.match(await s.dit(staff, '+change ban 2'), /pas la permission/);
  for (const x of ['change', 'dogrole']) assert.match(await s.dit(chef, `+setcmd ${x} 1`), /accessible à partir de la \*\*Perm1/);
  assert.match(await s.dit(staff, '+change ban 2'), /accessible à partir de la \*\*Perm2\*\*/);
  assert.match(await s.dit(staff, `+dogrole add <@&${roleHaut}>`), /peut maintenant utiliser/);
  // Une action ouverte à Perm 1 : elle passe, sans ouvrir les autres actions de la commande.
  assert.match(await s.dit(chef, '+setcmd blvoc truc 1'), /n'a pas d'action « truc »\. Ses actions : .*`add`/);
  assert.match(await s.dit(staff, '+blvoc add <@900000000000000002>'), /pas la permission/);
  await s.dit(chef, '+setcmd blvoc add 1');
  assert.doesNotMatch(await s.dit(staff, '+blvoc add <@900000000000000002>'), /pas la permission/);
  assert.match(await s.dit(staff, '+blvoc list'), /pas la permission/);
  // Retour au mode Discord : les permissions Discord reprennent la main sur les commandes sans niveau.
  for (const x of ['change', 'dogrole']) assert.match(await s.dit(chef, `+delcmd ${x} 1`), /remise par défaut/);
  await s.dit(chef, '+permmode discord');
  assert.match(await s.dit(admin, '+change ban 3'), /accessible à partir de la \*\*Perm3\*\*/);
  assert.match(await s.dit(admin, `+dogrole add <@&${roleMembre}>`), /peut maintenant utiliser/);
});

test('Gestion et Gestion publique : 11 perms, Gestions et Perm Admin, réglables par action, et +helpall en liste', async () => {
  for (const produit of ['Gestion', 'Gestion publique']) {
    const s = scene([[produit, undefined, { prefix: '+' }]]), chef = s.membre('900000000000000001'), role = '300000000000000021', staff = s.membre('900000000000000003', role);
    const perms = require(path.join(s.all[produit].d, 'src/permissions.js')), liste = p => perms.renderHelpAll(s.guild, chef.id, '0', 0, p).components[0].toJSON().components.filter(c => c.type === 10).map(c => c.content).join('\n');
    for (const [ecrit, lu] of [['gestion', 'Gestions'], ['perm admin', 'Perm Admin'], ['11', 'Perm11']]) {
      assert.match(await s.dit(chef, `+setcmd ban ${ecrit}`), new RegExp(`\\*\\*${lu}\\*\\*`));
      assert.match(await s.dit(chef, `+delcmd ban ${ecrit}`), /remise par défaut/);
    }
    assert.match(await s.dit(chef, '+setcmd ban 12'), /niveau : public, 1 à 11/);
    // Une seule action d'une commande : le reste garde sa permission.
    assert.match(await s.dit(chef, '+setcmd blvoc add 11'), /`\+blvoc add`/);
    assert.equal(perms.state(s.guild.id).levels['blvoc add'], 11);
    assert.match(await s.dit(chef, '+delcmd blvoc add 11'), /remise par défaut/);
    await s.dit(chef, `+setperm gestion <@&${role}>`);
    assert.equal(perms.memberLevel(s.guild, staff, staff.id), 12);
    // En liste, tout tient dans un message, et le choix ne vaut que pour ce serveur.
    await s.dit(chef, '+setcmd all 3');
    assert.match(await s.dit(chef, '+sethelpall liste'), /liste groupée/);
    for (const p of ['+', 'glow!!']) assert.ok(liste(p).length <= 4000, `${liste(p).length} caractères`);
    assert.match(liste('glow!!'), /Permission 3\*\*[\s\S]* et \d+ de plus[\s\S]*Perm Admin/);
    assert.ok(perms.renderHelpAll({ ...s.guild, id: '100000000000000099' }, chef.id, '0', 0, '+').components[0].toJSON().components.some(c => c.type === 1), 'un autre serveur garde le menu');
  }
});

test('Gestion : +botname change le nom affiché dans le help, et « default » le remet', async () => {
  const s = scene([['Gestion', undefined, { prefix: '+' }]]);
  const chef = s.membre('900000000000000001');
  assert.match(await s.dit(chef, '+help'), /Glow Bots/);
  assert.match(await s.dit(chef, '+botname Mon Bot'), /Mon Bot/);
  const aide = await s.dit(chef, '+help');
  assert.match(aide, /Mon Bot/);
  assert.doesNotMatch(aide, /Glow Bots/);
  assert.match(await s.dit(chef, '+botname default'), /Glow Bots/);
  assert.match(await s.dit(chef, '+help'), /Glow Bots/);
});

test('le bot d’une autre personne n’est ni montré ni réglable, et le panneau reste à celui qui l’ouvre', async () => {
  const s = scene([['Gestion', undefined, { prefix: '+' }], ['Sanction', '900000000000000005', { prefix: '-' }], ['Giveaway', undefined, { prefix: '!' }]]);
  const chef = s.membre('900000000000000001'), g = s.all.Gestion.client;
  assert.match(await s.dit(chef, '+change -absence 1'), /Aucun de tes bots/);
  assert.match(await s.dit(chef, '+permbots'), /Giveaway/);
  const clic = (customId, values = [], id = chef.id) => s.permbots.onInteraction({ customId, values, user: { id }, client: g, guild: s.guild });
  assert.match(clic(`pb_bot:${chef.id}`, ['3'], '900000000000000003').error, /ne t’appartient pas/);
  assert.match(clic(`pb_bot:${chef.id}`, ['2']).error, /plus en ligne/);
  const liste = clic(`pb_bot:${chef.id}`, ['3']);
  assert.ok(liste.rows.length >= 2);
  clic(`pb_lvl:${chef.id}:3:reroll`, ['2']);
  assert.match(clic(`pb_who:${chef.id}:3:reroll`, ['300000000000000021']).body, /Perm 2.*<@&300000000000000021>/);
  assert.match(clic(`pb_lvl:${chef.id}:3:reroll`, ['d']).body, /<@&300000000000000021>/);
  for (const r of [...liste.rows, ...clic(`pb_cmd0:${chef.id}:3`, ['*']).rows]) r.toJSON();
});

test('les emojis demandés par un bot sont copiés une fois, puis remplacés dans ses messages', async () => {
  const { EventEmitter } = require('events');
  const emojis = require(path.join(copieManager(), 'utils/appEmojis.js')), envois = [], crees = [];
  const own = new Collection([['7', { id: '7', name: '2deja' }]]);
  const client = Object.assign(new EventEmitter(), { user: { tag: 'bot' }, rest: { request: async o => { envois.push(o.body); } }, application: { emojis: { fetch: async () => own, create: async o => { if (o.name === '3casse') throw new Error('refus'); crees.push(o.name); return { id: '8', name: o.name }; } } } });
  emojis.setSource({ application: { emojis: { fetch: async () => [] } } });
  emojis.attach(client);
  const pret = client.copyEmojis([{ id: '10000000000000000', name: '1marteau' }, { id: '20000000000000000', name: '2deja' }, { id: '30000000000000000', name: '3casse' }]);
  client.emit('clientReady');
  const log = console.error; console.error = () => {}; await pret; console.error = log;
  await client.rest.request({ body: { content: '<:1marteau:10000000000000000> <:2deja:20000000000000000> <:3casse:30000000000000000>' } });
  assert.deepEqual(crees, ['1marteau']);
  assert.equal(envois[0].content, '<:1marteau:8> <:2deja:7> <:3casse:30000000000000000>');
  assert.ok(client.emo('10000000000000000') && !client.emo('30000000000000000'));
});

test('les emojis perso du manager arrivent sur un bot prêt avant lui', async () => {
  const { EventEmitter } = require('events');
  const dir = copieManager();
  const emojis = require(path.join(dir, 'utils/appEmojis.js')), envois = [];
  // Le bot racine (manager) est bien déclaré comme source dans son événement de connexion, et ses propres messages reçoivent le pack.
  assert.match(fs.readFileSync(path.join(dir, 'events/ready.js'), 'utf8'), /appEmojis\.setSource\(client\)/);
  assert.match(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), /require\('\.\/utils\/appEmojis'\)\.attach\(client\)/);
  const root = { application: { emojis: { fetch: async () => [{ id: '1', name: '294025silverscrollicon' }] } } };
  const own = new Collection([['9', { id: '9', name: '294025silverscrollicon' }]]);
  const client = Object.assign(new EventEmitter(), { user: { tag: 'bot' }, rest: { request: async o => { envois.push(o.body); } }, application: { emojis: { fetch: async () => own } } });
  emojis.attach(client);
  client.emit('clientReady');
  const pret = client.copyEmojis([]);
  emojis.setSource(root);
  await pret;
  await client.rest.request({ body: { content: '📜' } });
  assert.equal(envois[0].content, '<:294025silverscrollicon:9>');
});

const decores = new Map(); // une copie du manager par configuration : les textes des bots ne sont lus qu'une fois
// Un bot branché sur un faux Discord, avec ses emojis perso. `own` : ceux déjà sur son application ; `refuse` : ce que Discord refuse.
async function decore(product, { own = [], config = {}, refuse = () => null } = {}) {
  const { EventEmitter } = require('events');
  const id = JSON.stringify(config);
  if (!decores.has(id)) { decores.set(id, copieManager(config)); fs.symlinkSync(path.join(ROOT, 'bots'), path.join(decores.get(id), 'bots'), 'dir'); }
  const dir = decores.get(id), emojis = require(path.join(dir, 'utils/appEmojis.js')), decor = require(path.join(dir, 'utils/decor.js')), envois = [], crees = [];
  const liste = new Collection(own.map((name, n) => [String(n + 1), { id: String(n + 1), name }]));
  const client = Object.assign(new EventEmitter(), {
    user: { tag: 'bot' },
    rest: { request: async o => { envois.push(o.body); const e = refuse(o.body); if (e) throw Object.assign(new Error('Invalid Form Body'), e); } },
    application: { id: '42', emojis: { fetch: async () => liste, create: async ({ name }) => { crees.push(name); const e = { id: String(1000 + crees.length), name }; liste.set(e.id, e); return e; } } },
  });
  emojis.setSource({ application: { emojis: { fetch: async () => new Collection() } } });
  emojis.attach(client, product);
  client.emit('clientReady');
  // Les textes du bot sont lus, puis les icônes arrivent une par une.
  for (let n = -1; n !== crees.length;) { n = crees.length; await decor.knownOf(product); await new Promise(r => setTimeout(r, 15)); }
  // Envoie des blocs et rend ce qui part vraiment, les icônes écrites « [nom] ».
  const envoie = async (components, fullRoute = '/channels/1/messages') => {
    await client.rest.request({ fullRoute, body: { flags: 32768, components } });
    return JSON.parse(JSON.stringify(envois.at(-1).components).replace(/<:glow_(\w+):\d+>/g, '[$1]'));
  };
  return { client, decor, envois, crees, envoie };
}
const bloc = (...components) => ({ type: 17, components });
const ecrit = content => ({ type: 10, content });

test('emojis perso : chaque icône citée existe, en petite image', () => {
  const decor = require('../utils/decor'), images = require('../utils/icones.json');
  const cites = new Set([...decor.RULES.map(([icon]) => icon), ...Object.values(decor.CHARS), ...Object.values(decor.DOTS).flatMap(Object.values), ...Object.values(decor.DEFAULTS), 'ok', 'erreur', 'info', 'point', 'commande', 'membre']);
  for (const name of cites) assert.ok(images[name], `icône « ${name} » absente`);
  for (const [name, data] of Object.entries(images)) {
    const png = Buffer.from(data, 'base64');
    assert.equal(png.toString('latin1', 1, 4), 'PNG', name);
    assert.ok(png.length < 256 * 1024 && /^\w{2,32}$/.test(decor.PREFIX + name), name);
  }
  // Discord n'accepte pas plus de 2000 emojis par application.
  assert.ok(Object.keys(images).length < 1000);
  for (const [icon, texte] of [['logs', 'Salon des logs'], ['regles', 'Règlement'], ['reglages', 'Réglages'], ['supprimer', 'Supprimer le salon'], ['non', 'Annuler'], ['calendrier', 'Compte créé le'], ['question', 'Quel âge as-tu ?'], ['question', 'Pourquoi veux-tu rejoindre le staff ?']]) assert.equal(decor.pick(texte), icon, texte);
});

test('emojis perso : une réponse courte dit si c’est fait, refusé ou sans effet', () => {
  const { status } = require('../utils/decor');
  for (const t of ['Salon verrouillé.', 'Autothread activé dans #général', 'Le préfixe est maintenant `!`.', 'C’est noté.']) assert.equal(status(t), 'ok', t);
  for (const t of ['Il faut la permission « Gérer les rôles ».', 'Rôle introuvable.', 'Commande réservée.', 'Je ne peux pas bannir ce membre.', 'Raison obligatoire : ajoute-la, il manque un texte.']) assert.equal(status(t), 'erreur', t);
  for (const t of ['Ce membre est déjà banni.', 'Aucun avertissement.', 'Choisis deux membres différents.']) assert.equal(status(t), 'info', t);
});

test('emojis perso : titres, lignes, boutons, menus et phrases du bot, jamais ce qu’un client a écrit', async () => {
  const s = await decore('Gestion');
  const [c] = await s.envoie([bloc(
    ecrit('## Salon des logs'),
    ecrit('**Salon :** <#1>\n**Anciens messages :** non\nUn texte normal\n```\n**Salon :** dans un bloc de code\n```'),
    { type: 1, components: [{ type: 2, style: 2, label: 'Supprimer', custom_id: 'a' }, { type: 2, style: 2, label: 'Retour', custom_id: 'b', emoji: { name: '🦊' } }, { type: 2, style: 2, label: 'Léa', custom_id: 'c' }] },
  )]);
  assert.match(c.components[0].content, /^## \[logs\] Salon des logs$/);
  assert.match(c.components[1].content, /^\[salon\] \*\*Salon :\*\* <#1>\n/);
  assert.match(c.components[1].content, /\nUn texte normal\n```\n\*\*Salon :\*\* dans un bloc de code\n```$/, 'ni le texte courant ni le code');
  assert.deepEqual(c.components[2].components.map(b => b.emoji?.name), ['glow_supprimer', '🦊', undefined], 'un bouton déjà décoré ou inconnu reste tel quel');
  // Une phrase seule, et l'étoile passe-partout de Gestion remplacée par la bonne icône.
  assert.equal((await s.envoie([bloc(ecrit('Commande réservée.'))]))[0].components[0].content, '[erreur] Commande réservée.');
  assert.match((await s.envoie([bloc(ecrit('## ✨ Salon des logs'))]))[0].components[0].content, /^## \[logs\] Salon des logs$/);
  // Un texte venu d'ailleurs : nom d'un membre, d'un serveur…
  assert.equal((await s.envoie([bloc(ecrit('## Le repaire de Zoé'))]))[0].components[0].content, '## Le repaire de Zoé');
  // Écrit par un client : rien n'est ajouté, même quand le message est relu puis modifié.
  const brut = globalThis.__glowBrut, [b] = await s.envoie([bloc(brut(ecrit('## Salon des logs')), ecrit('## Salon des logs'))]);
  assert.deepEqual(b.components.map(x => x.content), ['## Salon des logs', '## [logs] Salon des logs']);
  assert.equal((await s.envoie([bloc({ ...b.components[0] })]))[0].components[0].content, '## Salon des logs');
  assert.equal((await brut(() => s.envoie([bloc(ecrit('## Salon des logs'))])))[0].components[0].content, '## Salon des logs');
  // Un webhook du serveur recopie le message de quelqu'un ; la réponse à une commande passe par celui du bot.
  assert.equal((await s.envoie([bloc(ecrit('## Salon des logs'))], '/webhooks/7/x'))[0].components[0].content, '## Salon des logs');
  assert.equal((await s.envoie([bloc(ecrit('## Salon des logs'))], '/webhooks/42/x'))[0].components[0].content, '## [logs] Salon des logs');
});

test('emojis perso : jamais trop long, et un message refusé repart sans ses icônes', async () => {
  let refus = true;
  const s = await decore('Gestion', { refuse: body => (refus && /glow_/.test(JSON.stringify(body)) ? { status: 400, code: 50035 } : null) });
  const message = [bloc(ecrit('## Salon des logs'))];
  assert.deepEqual(await s.envoie(message), message);
  assert.match(JSON.stringify(s.envois.at(-2)), /glow_logs/, 'essayé une fois avec');
  refus = false;
  const long = [bloc(ecrit(`## Salon des logs\n${'a'.repeat(3970)}`))];
  assert.deepEqual(await s.envoie(long), long, 'les 4000 caractères de Discord passent avant les icônes');
  // Un autre refus (permission manquante) remonte tel quel, sans deuxième envoi.
  const t = await decore('Gestion', { refuse: () => ({ status: 403, code: 50013 }) });
  await assert.rejects(t.envoie(message), e => e.code === 50013);
  assert.equal(t.envois.length, 1);
});

test('emojis perso : chaque bot n’ajoute que ceux qui lui manquent, et l’interrupteur coupe tout', async () => {
  const s = await decore('Giveaway', { own: ['glow_ok', 'glow_erreur', 'autre'] });
  assert.ok(s.crees.length > 30 && s.crees.includes('glow_rang'));
  assert.equal(new Set(s.crees).size, s.crees.length, 'aucun en double');
  assert.ok(!s.crees.includes('glow_ok') && !s.crees.includes('glow_erreur'));
  const message = [bloc(ecrit('## Salon de logs'))];
  const coupe = await decore('Giveaway', { config: { decor: false } });
  assert.deepEqual([await coupe.envoie(message), coupe.crees], [message, []]);
  for (const produit of ['Raid', 'Dmall', 'Everyone', 'Boost']) {
    const b = await decore(produit);
    assert.deepEqual([await b.envoie(message), b.crees], [message, []], produit);
  }
});

test('le manager enlève les commandes restées dans une autre portée', async () => {
  const dir = copieManager();
  const slash = require(path.join(dir, 'utils/slash.js'));
  const calls = [];
  const client = () => ({
    application: { id: 'app', commands: { set: async (body, guildId) => calls.push([guildId || null, body.length]) } },
    guilds: { cache: new Collection([['g1', { id: 'g1' }]]) },
    rest: { get: async () => [{ id: '1', type: 1, name: 'ancienne' }] }
  });
  const cmds = new Map([['/test', { data: { toJSON: () => ({ name: 'test', description: 'test' }) } }]]);
  // Commandes envoyées dans le serveur g1 : les restes globaux sont effacés.
  await slash.publish(client(), cmds, { guildId: 'g1' });
  await slash.cleanOther(client(), ['g1']);
  assert.deepEqual(calls, [['g1', 1], [null, 0]]);
  // Passage en global : les restes du serveur sont effacés.
  calls.length = 0;
  await slash.publish(client(), cmds);
  await slash.cleanOther(client(), [null]);
  assert.deepEqual(calls, [[null, 1], ['g1', 0]]);
  // Même portée : rien d'autre à nettoyer.
  calls.length = 0;
  await slash.publish(client(), cmds);
  await slash.cleanOther(client(), [null]);
  assert.deepEqual(calls, [[null, 1]]);
});

test('l’IA du manager parle à une API compatible OpenAI et ne montre jamais sa clé', async t => {
  const dir = copieManager({ ai: { url: '', key: '' } }), ia = require(path.join(dir, 'utils/ia.js')), cfg = require(path.join(dir, 'config.js'));
  const vus = []; let attente = 0, etat = 200, texteIA = '<think>hum {</think>Voici : {"ok":true,"n":3} voilà';
  const srv = require('http').createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => {
    vus.push([q.method, q.url, q.headers.authorization, b && JSON.parse(b)]);
    const dit = (code, o) => { r.writeHead(code, { 'content-type': 'application/json', ...(code === 429 && attente ? { 'retry-after': '1' } : {}) }); r.end(JSON.stringify(o)); };
    if (attente && b) { dit(429, {}); attente = 0; return; }
    if (etat !== 200) return dit(etat, { error: { message: 'secret-123' } });
    if (q.url === '/v1/models') return dit(200, { data: [{ id: 'whisper-large-v3' }, { id: 'petit-modele' }, { id: 'openai/gpt-oss-120b' }] });
    if (JSON.parse(b).response_format) return dit(400, { error: { message: 'response_format' } });
    dit(200, { choices: [{ message: { content: texteIA } }] });
  }); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); t.after(() => srv.close());
  assert.equal(ia.ready(), false);
  await assert.rejects(ia.ask({ system: 'a', user: 'b' }), /Aucune IA/);
  cfg.ai = { url: `http://127.0.0.1:${srv.address().port}/`, key: 'secret-123' };
  assert.equal(ia.ready(), true);
  assert.deepEqual(await ia.ask({ system: 'a', user: 'b' }), { ok: true, n: 3 }, 'sans mode JSON, avec du texte autour');
  assert.deepEqual(vus.map(v => v[1]), ['/v1/models', '/v1/chat/completions', '/v1/chat/completions']);
  assert.equal(vus[2][2], 'Bearer secret-123'); assert.equal(vus[2][3].model, 'openai/gpt-oss-120b');
  assert.equal(vus[1][3].reasoning_effort, 'low'); assert.equal(vus[2][3].reasoning_effort, undefined);
  await ia.ask({ system: 'a', user: 'b' }); assert.equal(vus.length, 4, 'ce que le modèle ne comprend pas n’est pas redemandé');
  // Limite atteinte une seconde, puis un format refusé : l'analyse arrive quand même.
  cfg.ai = { ...cfg.ai, model: 'autre' }; attente = 1; vus.length = 0;
  assert.deepEqual(await ia.ask({ system: 'a', user: 'b' }), { ok: true, n: 3 }); assert.equal(vus.length, 3);
  // Une conversation : du texte, sans ce que le modèle pense tout haut, et les anciens messages suivent.
  texteIA = '<think>hum</think> Salut Léa !'; vus.length = 0;
  assert.equal(await ia.chat({ system: 's', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }] }), 'Salut Léa !');
  assert.deepEqual([vus[0][3].messages.length, vus[0][3].response_format], [4, undefined]);
  texteIA = 'désolé'; await assert.rejects(ia.ask({ system: 'a', user: 'b' }), /n’importe quoi/);
  for (const [code, dit] of [[401, /refuse la clé/], [429, /limite gratuite/], [503, /en panne/]]) { etat = code; await assert.rejects(ia.ask({ system: 'a', user: 'b' }), e => dit.test(e.message) && !/secret/.test(e.message) && e.ia); }
  cfg.ai = { key: 'gsk_x' }; assert.equal(ia.settings().url, 'https://api.groq.com/openai/v1');
  cfg.ai = { key: 'gsk_x', on: false }; assert.equal(ia.ready(), false);
  // La commande répond sans montrer la clé, et le site ne la reçoit jamais.
  const vu = JSON.stringify(require(path.join(dir, 'utils/managerpanel.js')).settings(null));
  assert.match(vu, /Clé de l’IA/); assert.ok(!vu.includes('gsk_x'));
  const dits = [], i = id => ({ user: { id }, reply: async p => dits.push(texte(p)), deferReply: async () => {}, editReply: async p => dits.push(texte(p)) }), { execute } = require(path.join(dir, 'commands/ia.js'));
  etat = 200; texteIA = '{"ok":true}';
  Object.assign(require(path.join(dir, 'config.js')), { ai: { url: `http://127.0.0.1:${srv.address().port}/v1`, key: 'secret-123', model: 'mon-modele' }, ownerIds: ['1'] });
  await execute(i('2')); await execute(i('1'));
  assert.match(dits[0], /réservée aux owners/); assert.match(dits[1], /répond bien.*mon-modele/s); assert.ok(!dits.join().includes('secret-123'));
  // Le bouton « Vérifier l’IA » du site et de l'appli : owners seulement, et une phrase claire si ça rate.
  fs.writeFileSync(path.join(dir, 'data/web.json'), JSON.stringify({ secret: 'a'.repeat(64) }));
  const regle = ai => { const c = path.join(dir, 'config.js'); fs.writeFileSync(c, `module.exports = ${JSON.stringify({ ...require(c), ai })};`); delete require.cache[require.resolve(c)]; };
  regle(require(path.join(dir, 'config.js')).ai);
  const port = await new Promise(ok => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const wp = require(path.join(dir, 'utils/webpanel.js')), jeton = uid => { const p = Buffer.from(JSON.stringify({ uid, iat: Date.now(), exp: Date.now() + 3600000 })).toString('base64url'); return `${p}.${require('crypto').createHmac('sha256', 'a'.repeat(64)).update(p).digest('base64url')}`; };
  await wp.start({ user: { id: '9', tag: 'M#1', displayAvatarURL: () => '' }, users: { fetch: async id => ({ id, username: `u${id}`, displayAvatarURL: () => '' }), cache: new Collection() }, guilds: { cache: new Collection() }, channels: { cache: new Collection() }, on() {}, ws: { ping: 1 } }, { port });
  t.after(() => wp.stop());
  const site = async (uid, method, route) => { const r = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { Authorization: `Bearer ${jeton(uid)}`, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined }), b = await r.json(); assert.ok(!JSON.stringify(b).includes('secret-123')); return [r.status, b]; };
  // Le site : compressé, puis « rien de neuf » tant que le fichier ne change pas.
  const brut = (route, headers = {}) => new Promise((ok, non) => require('http').get({ host: '127.0.0.1', port, path: route, headers }, r => { const c = []; r.on('data', d => c.push(d)).on('end', () => ok([r.statusCode, r.headers, Buffer.concat(c)])); }).on('error', non));
  const vrai = fs.readFileSync(path.join(dir, 'web/app.js')), [, h1, z] = await brut('/app.js', { 'accept-encoding': 'gzip' });
  assert.ok(z.length < vrai.length / 3 && require('zlib').gunzipSync(z).equals(vrai)); assert.ok((await brut('/app.js'))[2].equals(vrai));
  const encore = await brut('/app.js', { 'accept-encoding': 'gzip', 'if-none-match': h1.etag }); assert.deepEqual([encore[0], encore[2].length], [304, 0]);
  fs.appendFileSync(path.join(dir, 'web/app.js'), '\n// nouveau'); assert.equal((await brut('/app.js', { 'accept-encoding': 'gzip', 'if-none-match': h1.etag }))[0], 200);
  assert.equal((await site('2', 'POST', '/api/manager/ia'))[0], 403);
  assert.equal((await site('1', 'GET', '/api/manager'))[1].about.ia, true);
  const [code, bon] = await site('1', 'POST', '/api/manager/ia'); assert.equal(code, 200); assert.match(bon.message, /répond bien : mon-modele/);
  etat = 401; assert.deepEqual(await site('1', 'POST', '/api/manager/ia'), [502, { error: 'L’IA refuse la clé.' }]);
  regle({}); assert.equal((await site('1', 'POST', '/api/manager/ia'))[0], 400);
});

test('la version de l’appli iOS n’est servie que si l’IPA correspond à son empreinte', () => {
  const ios = require('../utils/iosupdate.js');
  const bytes = Buffer.from('ipa-de-test'), sha = require('crypto').createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(ios.check(JSON.stringify({ version: '2.0.0', sha256: sha }), bytes), { version: '2.0.0', sha256: sha, size: bytes.length });
  assert.throws(() => ios.check(JSON.stringify({ version: '2.0.0', sha256: '0'.repeat(64) }), bytes), /ne correspond pas/);
  assert.throws(() => ios.check(JSON.stringify({ version: 'deux', sha256: sha }), bytes), /ne correspond pas/);
  // Lien d'installation directe (IPA signé) : gardé seulement s'il vise un fichier https, jamais autre chose.
  const lien = 'itms-services://?action=download-manifest&url=https://nth-oficiell.github.io/Bot-plz/manifest.plist';
  assert.deepEqual(ios.check(JSON.stringify({ version: '2.0.0', sha256: sha, install: lien }), bytes),
    { version: '2.0.0', sha256: sha, size: bytes.length, install: lien });
  assert.equal(ios.check(JSON.stringify({ version: '2.0.0', sha256: sha, install: 'itms-services://?url=http://pirate' }), bytes).install, undefined);
  assert.equal(ios.check(JSON.stringify({ version: '2.0.0', sha256: sha, install: 'javascript:alert(1)' }), bytes).install, undefined);
});

test('l’appli iOS lit la version et l’IPA sur le manager, sans connexion', async t => {
  const dir = copieManager();
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data/web.json'), JSON.stringify({ secret: 'a'.repeat(64) }));
  const fake = Buffer.from('PK-faux-ipa'), sha = require('crypto').createHash('sha256').update(fake).digest('hex');
  fs.writeFileSync(path.join(dir, 'utils/iosupdate.js'), `const bytes = Buffer.from(${JSON.stringify(fake.toString('base64'))}, 'base64');\nmodule.exports = { latest: async () => (globalThis.__iosNone ? null : { at: Date.now(), sha: 'x', info: { version: '9.9.9', sha256: '${sha}', size: bytes.length }, bytes }) };\n`);
  const port = await new Promise(ok => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const wp = require(path.join(dir, 'utils/webpanel.js'));
  const client = { user: { id: '9', tag: 'M#1', displayAvatarURL: () => '' }, users: { fetch: async id => ({ id, username: `u${id}`, displayAvatarURL: () => '' }), cache: new Collection() }, guilds: { cache: new Collection() }, channels: { cache: new Collection() }, on() {}, ws: { ping: 1 } };
  await wp.start(client, { port });
  t.after(() => { globalThis.__iosNone = false; delete globalThis.__iosNone; return wp.stop(); });
  const v = await fetch(`http://127.0.0.1:${port}/api/app/ios/version`);
  assert.equal(v.status, 200);
  assert.deepEqual(await v.json(), { version: '9.9.9', sha256: sha, size: fake.length });
  const r = await fetch(`http://127.0.0.1:${port}/api/app/ios/ipa`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="GlowBots.ipa"');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), fake);
  globalThis.__iosNone = true;
  const none = await fetch(`http://127.0.0.1:${port}/api/app/ios/version`);
  assert.equal(none.status, 404);
  assert.match((await none.json()).error, /Aucune version de l’appli iOS/);
});

test('l’appli iOS se connecte à Discord directement, avec le relais GitHub et l’échange PKCE du manager', async t => {
  const dir = copieManager();
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data/web.json'), JSON.stringify({ secret: 'a'.repeat(64) }));
  const port = await new Promise(ok => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const wp = require(path.join(dir, 'utils/webpanel.js'));
  const client = { application: { id: '123456789012345678' }, user: { id: '9', tag: 'M#1', displayAvatarURL: () => '' }, users: { fetch: async id => ({ id, username: `u${id}`, displayAvatarURL: () => '' }), cache: new Collection() }, guilds: { cache: new Collection() }, channels: { cache: new Collection() }, on() {}, ws: { ping: 1 } };
  await wp.start(client, { port });
  t.after(() => wp.stop());
  // L'appli lit l'identifiant Discord et la page GitHub de relais dans /api/state.
  const etat = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
  assert.equal(etat.info.mode, 'relay');
  assert.equal(etat.info.appId, '123456789012345678');
  assert.equal(etat.info.redirectUri, 'https://nth-oficiell.github.io/glow-oauth/oauth.html');
  // Discord est simulé ; les appels au manager passent par le vrai réseau.
  const vrai = globalThis.fetch, vus = [];
  let reponse = 'ok';
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (!u.startsWith('https://discord.com/')) return vrai(url, init);
    vus.push([u, String(init.body || '')]);
    if (u.endsWith('/oauth2/token')) {
      if (reponse === 'refus') return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) };
      return { ok: true, json: async () => ({ access_token: 'jeton-discord' }) };
    }
    if (u.endsWith('/users/@me')) return { ok: true, json: async () => ({ id: '42', username: 'nth', global_name: 'NTH', avatar: null }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  t.after(() => { globalThis.fetch = vrai; });
  const appel = body => fetch(`http://127.0.0.1:${port}/api/app/discord`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const verifier = 'a'.repeat(43), code = 'code-discord-1234567890';
  const r = await appel({ code, verifier });
  assert.equal(r.status, 200);
  const { token } = await r.json();
  assert.equal(wp.verifySession(token), '42');
  const envoi = vus.find(v => v[0].endsWith('/oauth2/token'));
  assert.ok(envoi, 'le manager échange le code avec Discord');
  const form = new URLSearchParams(envoi[1]);
  assert.deepEqual([form.get('client_id'), form.get('code'), form.get('redirect_uri'), form.get('code_verifier'), form.get('grant_type')], ['123456789012345678', code, 'https://nth-oficiell.github.io/glow-oauth/oauth.html', verifier, 'authorization_code']);
  // Code ou preuve PKCE invalides : refusé sans contacter Discord.
  vus.length = 0;
  assert.equal((await appel({ code: 'x', verifier })).status, 400);
  assert.equal((await appel({ code, verifier: 'trop-court' })).status, 400);
  assert.equal(vus.length, 0);
  // Discord refuse le code : message clair, pas de session.
  reponse = 'refus';
  const ko = await appel({ code, verifier });
  assert.equal(ko.status, 400);
  assert.match((await ko.json()).error, /Code expiré/);
  // Un manager avec sa propre adresse de redirection garde sa page de connexion.
  const c = path.join(dir, 'config.js');
  fs.writeFileSync(c, `module.exports = ${JSON.stringify({ ...require(c), webPanel: { clientId: '123456789012345678', redirectUri: 'https://exemple.fr/auth/callback' } })};`);
  delete require.cache[require.resolve(c)];
  const futur = new Date(Date.now() + 2000); fs.utimesSync(c, futur, futur);
  const direct = await appel({ code, verifier });
  assert.equal(direct.status, 400);
  assert.match((await direct.json()).error, /page de connexion/);
});

test('un seul port public : le panneau web le garde et le callback OAuth2 Restore passe par lui', async t => {
  const dir = copieManager();
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data/web.json'), JSON.stringify({ secret: 'a'.repeat(64) }));
  const port = await new Promise(ok => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const wp = require(path.join(dir, 'utils/webpanel.js'));
  const client = { application: { id: '123456789012345678' }, user: { id: '9', tag: 'M#1', displayAvatarURL: () => '' }, users: { fetch: async id => ({ id, username: 'u' + id, displayAvatarURL: () => '' }), cache: new Collection() }, guilds: { cache: new Collection() }, channels: { cache: new Collection() }, on() {}, ws: { ping: 1 }, isReady: () => true };
  await wp.start(client, { port });
  const bot = copieBot('OAuth2 Restore', { clientSecret: 'secret-de-test', subId: '7' }, dir);
  const ancien = process.env.SERVER_PORT;
  process.env.SERVER_PORT = String(port);
  const oweb = require(path.join(bot, 'src/web.js'));
  const sub = { id: 7, product: 'OAuth2 Restore' };
  const base = 'http://127.0.0.1:' + port;
  t.after(async () => {
    try { await oweb.stop(sub); } catch {}
    if (ancien === undefined) delete process.env.SERVER_PORT; else process.env.SERVER_PORT = ancien;
    await wp.stop();
  });
  const serveur = await oweb.ensure(sub, { user: { id: '123456789012345678' }, guilds: { cache: new Collection() } });
  assert.deepEqual(serveur, { ok: true, port }, 'le callback rejoint le port du panneau au lieu de le prendre');
  const etat = await fetch(base + '/api/state');
  assert.equal(etat.status, 200);
  assert.equal((await etat.json()).info.appId, '123456789012345678');
  const cb = await fetch(base + '/callback/7?code=x&state=y');
  assert.equal(cb.status, 400);
  assert.match(await cb.text(), /Lien invalide/);
  await oweb.stop(sub);
  assert.equal((await fetch(base + '/api/state')).status, 200);
  assert.equal((await fetch(base + '/callback/7')).status, 404);
});

test('la mise à jour iOS se lit sur la branche ios-build, réessaie vite et reste servie sans GitHub', async t => {
  const dir = copieManager();
  const fake = Buffer.from('PK-faux-ipa-ios');
  const sha = require('crypto').createHash('sha256').update(fake).digest('hex');
  fs.writeFileSync(path.join(dir, 'utils/repofiles.js'), [
    "module.exports = { BRANCH: 'main', ghGet: async endpoint => {",
    "  const g = globalThis.__iosGh; g.appels++;",
    "  if (g.panne) throw Object.assign(new Error('HTTP 502'), { status: 502 });",
    "  if (endpoint === '/contents/dist?ref=ios-build') return [{ name: 'version.json', sha: 'b1' }, { name: 'GlowBots.ipa', sha: 'b2' }];",
    "  if (endpoint === '/git/blobs/b1') return { content: g.json, encoding: 'base64' };",
    "  if (endpoint === '/git/blobs/b2') return { content: g.ipa, encoding: 'base64' };",
    "  throw new Error('adresse inconnue : ' + endpoint);",
    "} };",
  ].join('\n'));
  const vraiNow = Date.now, vraiWarn = console.warn;
  let maintenant = vraiNow();
  Date.now = () => maintenant;
  console.warn = () => {};
  globalThis.__iosGh = { appels: 0, panne: true, json: Buffer.from(JSON.stringify({ version: '9.9.9', sha256: sha })).toString('base64'), ipa: fake.toString('base64') };
  t.after(() => { Date.now = vraiNow; console.warn = vraiWarn; delete globalThis.__iosGh; });
  const ios = require(path.join(dir, 'utils/iosupdate.js'));
  assert.equal(await ios.latest(), null, 'GitHub en panne : aucune version');
  globalThis.__iosGh.panne = false;
  assert.equal(globalThis.__iosGh.appels, 1);
  maintenant += 5000;
  assert.equal(await ios.latest(), null, 'pas de nouvel essai à chaque demande');
  assert.equal(globalThis.__iosGh.appels, 1);
  maintenant += 30000;
  const v = await ios.latest();
  assert.deepEqual(v.info, { version: '9.9.9', sha256: sha, size: fake.length });
  assert.deepEqual(v.bytes, fake);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'data/ios-update.json'), 'utf8')), { version: '9.9.9', sha256: sha });
  assert.deepEqual(fs.readFileSync(path.join(dir, 'data/ios-update.ipa')), fake);
  const appels = globalThis.__iosGh.appels;
  maintenant += 60000;
  await ios.latest();
  assert.equal(globalThis.__iosGh.appels, appels, 'la version est gardée 5 minutes');
  maintenant += 5 * 60 * 1000;
  globalThis.__iosGh.panne = true;
  const garde = await ios.latest();
  assert.equal(garde.info.version, '9.9.9', 'en cas de panne, la dernière version connue reste servie');
  assert.deepEqual(garde.bytes, fake);
  // Manager redémarré (mémoire vide) et GitHub en panne : la copie gardée dans data/ prend le relais.
  delete require.cache[require.resolve(path.join(dir, 'utils/iosupdate.js'))];
  const ios2 = require(path.join(dir, 'utils/iosupdate.js'));
  const disque = await ios2.latest();
  assert.equal(disque.info.version, '9.9.9');
  assert.deepEqual(disque.bytes, fake);
});

test('Réponses en une fois : « réfléchit » ne part que si la commande tarde', async () => {
  const dir = copieManager(), { Client, ChatInputCommandInteraction, ButtonInteraction, MessageFlags, AttachmentBuilder } = require('discord.js');
  const rep = require(path.join(dir, 'utils/reponse.js')), dort = ms => new Promise(r => setTimeout(r, ms));
  const client = new Client({ intents: [] }), appels = [];
  let refuse = null;
  const note = m => async (url, o = {}) => {
    appels.push([m, /callback/.test(url) ? o.body.type : decodeURIComponent(url.replace(/.*messages\//, '')), o.body?.data ?? o.body]);
    if (refuse) { const e = refuse; refuse = null; throw e; }
    const message = { id: '9', channel_id: '5', author: { id: '1', username: 'b', discriminator: '0' }, content: 'ok', timestamp: new Date().toISOString(), components: [], attachments: [], embeds: [], mentions: [], mention_roles: [], type: 0, flags: 0 };
    return /callback/.test(url) ? { interaction: { id: '1', type: 2 }, resource: { type: 4, message } } : message;
  };
  for (const m of ['post', 'patch', 'get', 'delete']) client.rest[m] = note(m);
  const neuve = (C, plus) => new C(client, { id: String((BigInt(Date.now() - 1420070400000) << 22n)), application_id: '1', token: 't', version: 1, channel_id: '5', channel: { id: '5', type: 1 }, user: { id: '2', username: 'u', discriminator: '0' }, entitlements: [], authorizing_integration_owners: {}, ...plus });
  const slash = () => neuve(ChatInputCommandInteraction, { type: 2, data: { id: '3', name: 'x', type: 1 } });
  const bouton = () => neuve(ButtonInteraction, { type: 3, data: { component_type: 2, custom_id: 'a' }, message: { id: '9', channel_id: '5', content: '' } });
  const types = () => appels.splice(0).map(a => a[1]);

  // Un bot qui n'est pas concerné garde le fonctionnement d'origine.
  let i = slash(); await i.deferReply(); await i.editReply('a');
  assert.deepEqual(types(), [5, '@original']);
  rep.attach(client);

  // Réponse prête tout de suite : un seul envoi, privé comme demandé, et editReply rend bien le message.
  i = slash(); await i.deferReply({ flags: MessageFlags.Ephemeral });
  assert.ok(i.deferred && !appels.length);
  assert.equal((await i.editReply({ content: 'a' })).id, '9');
  assert.ok(i.deferred && i.replied);
  assert.equal(appels[0][2].flags, MessageFlags.Ephemeral);
  assert.deepEqual(types(), [4]);
  await i.editReply('b'); assert.deepEqual(types(), ['@original']);

  // Trop long : l'accusé part tout seul, puis la réponse.
  i = slash(); await i.deferReply(); await dort(rep.PATIENCE + 60);
  assert.deepEqual(types(), [5]);
  await i.editReply('a'); assert.deepEqual(types(), ['@original']);

  // Un bouton : la modification part à la place de l'accusé ; un message en plus attend l'accusé.
  i = bouton(); await i.deferUpdate(); await i.editReply('a'); assert.deepEqual(types(), [7]);
  i = bouton(); await i.deferUpdate(); await i.followUp('a'); assert.deepEqual(types().slice(0, 1), [6]);

  // Refusée par Discord : la commande peut encore dire ce qui ne va pas.
  i = slash(); await i.deferReply(); refuse = Object.assign(new Error('Invalid Form Body'), { code: 50035 });
  await assert.rejects(i.editReply('a'), /Invalid/);
  await i.editReply('erreur'); assert.deepEqual(types(), [4, 4]);

  // Un gros fichier : l'accusé d'abord.
  i = slash(); await i.deferReply(); await i.editReply({ files: [new AttachmentBuilder(Buffer.alloc(2_000_000), { name: 'a.png' })] });
  assert.deepEqual(types(), [5, '@original']);
  await client.destroy();
});

test('Images : dessinées dans un autre fil, exactement les mêmes', async () => {
  const ouvriers = require(path.join(copieManager(), 'utils/ouvriers.js'));
  for (const bot of ['Stats', 'Gestion']) {
    const t = require(path.join(__dirname, '..', 'bots', bot, 'src', 'toile.js'));
    const faire = async () => {
      const photo = { width: 2, height: 2, data: Uint8ClampedArray.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 9, 9, 255]) }, c = t.toile(300, 120);
      await c.backdrop('#101016', [[40, 40, 200, [96, 78, 190], 0.7]], photo, 0.5);
      c.pose(await c.cliche());
      c.box(10, 10, 100, 40, '#ff8800', 8); c.disc(200, 60, 30, null, photo); c.line([[0, 0], [90, 90]], '#ffffff', 2);
      const w = c.text('Un texte trop long pour tenir ici', 20, 80, 24, '#ffffff', { max: 150 });
      assert.ok(w > 100 && w <= 150);
      return c.png();
    };
    const ici = await faire();
    ouvriers.installer();
    try {
      const ailleurs = await faire();
      assert.ok(ouvriers.etat().fils >= 1);
      assert.ok(ici.equals(ailleurs), bot);
      await assert.rejects(t.photo(Buffer.from('pas une image')));
    } finally { delete globalThis.__glowOuvriers; }
  }
  ouvriers.arreter();
});

test('discord : une modification que Discord ferait attendre longtemps est abandonnée, sans bloquer les suivantes', async t => {
  const dir = copieManager(), { Client } = require('discord.js'), v = require(path.join(dir, 'utils/vitesse.js'));
  const c = new Client({ intents: [] }); v.attach(c); c.rest.setToken('faux');
  t.after(() => c.destroy());
  let attente = '900', n = 0;
  const warn = console.warn, dit = []; console.warn = m => dit.push(m); t.after(() => { console.warn = warn; });
  c.rest.options.makeRequest = async () => { n++; return attente ? new Response('{"message":"x","retry_after":900,"code":30046}', { status: 429, headers: { 'content-type': 'application/json', 'retry-after': attente } }) : new Response('{"id":"2"}', { status: 200, headers: { 'content-type': 'application/json' } }); };
  const route = '/channels/100000000000000001/messages/100000000000000002';
  await assert.rejects(c.rest.patch(route, { body: {} }), { name: /RateLimitError/ });
  await assert.rejects(c.rest.patch(route, { body: {} }), { name: /RateLimitError/ });
  attente = null;
  assert.equal((await c.rest.patch(route, { body: {} })).id, '2', 'la suivante passe');
  assert.equal(n, 3); assert.equal(dit.length, 1, 'dit une seule fois par heure'); assert.match(dit[0], /900 s/);
});

test('protections : Shield reconnaît les bots du manager et lit les réglages des Gestion du même serveur seulement', () => {
  const manager = copieManager(), dir = copieBot('Gestion', {}, manager);
  const avant = globalThis.__glowSecur;
  const secur = require(path.join(manager, 'utils/secur.js')), permbots = require(path.join(manager, 'utils/permbots.js'));
  const store = require(path.join(dir, 'src/store.js'));
  store.set('g', 'raid', { flags: { antiban: true, antibot: false }, whitelist: ['ami'], punition: 'kick' });
  store.set('g', 'automod', { antiinvite: true });
  store.set('g', 'salonsroles', { noderank: ['vip'] });
  store.set('ailleurs', 'raid', { flags: { antiban: true } });
  const client = { user: { id: 'gestion-id' }, isReady: () => true, guilds: { cache: new Map([['g', {}]]) } };
  permbots.attach(client, { id: 1, product: 'Gestion', ownerId: '400000000000000001' }, dir);
  try {
    assert.equal(secur.ours('gestion-id'), true);
    assert.equal(secur.ours('inconnu'), false);
    const r = secur.gestion('g');
    assert.deepEqual([r.flags, r.antilink, r.punition], [{ antiban: true }, 'invite', 'kick']);
    assert.ok(r.trusted.includes('ami') && r.trusted.includes('400000000000000001'));
    assert.deepEqual(secur.noderank('g'), ['vip']);
    assert.equal(secur.gestion('ailleurs'), null, 'Gestion n’est pas sur ce serveur');
    assert.equal(secur.shieldOn('g'), false);
    assert.equal(store.peek('g', 'raid').whitelist.length, 1, 'rien n’est effacé dans Gestion');
  } finally { permbots.forget(1); globalThis.__glowSecur = avant; }
});

test('site : Shield règle aussi ses mots interdits et son mode raid doux', async () => {
  const dir = copieManager(), bot = copieBot('Shield', {}, dir), sub = { id: 1, product: 'Shield', ownerId: '1' }, G = '100000000000000001';
  const site = require(path.join(dir, 'utils/botsettings.js')), vide = () => ({ cache: new Collection() });
  const runner = { dirOf: () => bot, get: () => ({ user: { username: 'Shield' }, guilds: { cache: new Collection([[G, { id: G, name: 'Chez moi', client: { user: { id: 'moi' } }, members: { me: null }, emojis: vide(), roles: vide(), channels: vide() }]]) } }) };
  const ids = site.getGuildSettings(sub, runner, G).sections.map(s => s.id);
  for (const id of ['protections', 'joinguard', 'raiddoux', 'mots']) assert.ok(ids.includes(id), id);
  await site.applyGuildSettings(sub, runner, G, { values: { words: ['Patate', 'navet'], 'doux.on': true, 'doux.joins': 5 } });
  const r = require(path.join(bot, 'src/utils/raiddoux.js')).config(G);
  assert.deepEqual([r.on, r.joins, r.seconds], [true, 5, 30]);
  assert.deepEqual(require(path.join(bot, 'src/utils/mots.js')).words(G), ['patate', 'navet']);
});

test('un produit retiré (plus de dossier bots/) : bot éteint, données gardées, le reste du /sync continue', async () => {
  const dir = copieManager({ ownerIds: ['1'] }), modele = path.join(dir, 'bots/Essai'), garde = path.join(dir, 'Buyer/2/data/x.json');
  for (const [f, t] of [[path.join(modele, 'product.json'), '{}'], [path.join(modele, 'index.js'), '// v1'], [garde, '{}']]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
  const { data } = require(path.join(dir, 'utils/db.js')), runner = require(path.join(dir, 'utils/runner.js')), errorlog = require(path.join(dir, 'utils/errorlog.js'));
  const vivant = { id: 1, product: 'Essai', token: 'x', ownerId: 'a', expiresAt: Date.now() + 86400000 }, parti = { ...vivant, id: 2, product: 'Parti' };
  data.subs = [vivant, parti];
  assert.deepEqual([runner.retired('Essai'), runner.retired('Parti')], [false, true]);
  assert.deepEqual(await runner.start(parti), { ok: false, error: 'Ce bot n’est plus proposé.' });
  assert.equal(errorlog.recent(30, 2).length, 0, 'rien dans le journal d’erreurs');
  const lances = [], coupes = [];
  runner.start = async s => { lances.push(s.id); return { ok: true }; };
  runner.stop = id => coupes.push(id);
  // Ni GitHub ni npm : le /sync travaille sur ce qui est déjà là.
  const remplace = (f, exports) => { const id = path.join(dir, f); require.cache[id] = { id, filename: id, loaded: true, exports }; };
  remplace('index.js', { syncFromGithub: async () => ({ commitSha: 'abc', updated: [], removed: [], failed: [] }) });
  remplace('utils/deps.js', { missing: () => [], ensure: async () => ({ installed: [] }) });
  let dit = '';
  await require(path.join(dir, 'utils/sync.js')).run({ show: async p => { dit = texte(p); }, source: 'essai' });
  assert.deepEqual([lances, coupes.filter(id => id === 2)], [[1], [2]]);
  assert.doesNotMatch(dit, /Échecs|Parti/);
  assert.ok(fs.existsSync(garde), 'les données restent');
  const panels = require(path.join(dir, 'utils/panels.js'));
  assert.match(texte({ components: panels.buildManage(parti) }), /Ce bot n’est plus proposé/);
  const renouvellement = require(path.join(dir, 'utils/shop.js')).buildRenewDur(parti);
  assert.match(texte({ components: renouvellement.filter(Boolean) }), /n’est plus proposé/);
});
