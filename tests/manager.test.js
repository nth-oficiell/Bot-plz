// La boutique et la mise à jour : des dates, de l'argent et des redémarrages.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Collection, PermissionsBitField } = require('discord.js');
const { bots, copieBot, copieManager, texte } = require('./outils');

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
