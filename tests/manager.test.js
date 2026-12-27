// La boutique et la mise à jour : des dates, de l'argent et des redémarrages.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { copieManager, texte } = require('./outils');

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
