// Le comportement des fonctions qui font mal quand elles cassent : sanctions, tirages, suppressions, accès.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection, PermissionsBitField, SnowflakeUtil } = require('discord.js');
const { copieBot, texte } = require('./outils');

const charge = (dir, f) => require(path.join(dir, f));
const roles = list => new Collection(list.map(r => [r.id, r]));

test('Gestion : +diagnostic trouve les salons et rôles supprimés et les rôles trop hauts', () => {
  const dir = copieBot('Gestion');
  const store = charge(dir, 'src/store.js'), { scan, panel } = charge(dir, 'src/diagnostic.js');
  const id = n => String(100000000000000000n + BigInt(n));
  const channel = (n, can) => [id(n), { id: id(n), permissionsFor: () => ({ has: () => can }) }];
  const guild = {
    id: 'g',
    channels: { cache: new Map([channel(1, true), channel(2, false)]) },
    roles: { cache: roles([{ id: id(10), position: 1 }, { id: id(11), position: 9 }]) },
    members: { me: { permissions: new PermissionsBitField(PermissionsBitField.All & ~8n & ~PermissionsBitField.Flags.BanMembers), roles: { highest: { id: 'moi', position: 5 }, botRole: null } } },
  };
  assert.deepEqual(scan(guild).missing, ['BanMembers']);
  store.set('g', 'captcha', { role: id(99), channel: id(1) });
  store.set('g', 'autorole', { roles: [id(11)] });
  store.set('g', 'logchannels', { modlog: id(2) });
  store.set('g', 'counting', { channel: id(1) });
  const r = scan(guild);
  assert.deepEqual(r.off.map(o => o.name).sort(), ['Captcha', 'Logs', 'Rôles à l’arrivée']);
  assert.deepEqual(r.ok, ['Salon de comptage']);
  assert.match(texte(panel(guild)), /4 points à corriger/);
});

test('Gestion : +autoclear garde les messages d’avant et les messages épinglés', async () => {
  const dir = copieBot('Gestion');
  const store = charge(dir, 'src/store.js'), auto = charge(dir, 'src/autoclear.js');
  const now = Date.now();
  const msg = (min, pinned = false) => { const t = now - min * 60000; return { id: SnowflakeUtil.generate({ timestamp: t }).toString(), createdTimestamp: t, pinned, min }; };
  let messages = [msg(600), msg(200), msg(190, true), msg(130), msg(50)], lectures = 0;
  const ch = {
    id: 'c',
    messages: { fetch: async o => { lectures++; return new Collection(messages.filter(m => BigInt(m.id) > BigInt(o.after)).slice(0, o.limit).map(m => [m.id, m])); } },
    bulkDelete: async ids => { messages = messages.filter(m => !ids.includes(m.id)); },
  };
  const client = { isReady: () => true, guilds: { cache: new Map([['g', { channels: { cache: new Map([['c', ch]]) } }]]) } };
  store.set('g', 'autoclear', { c: { ms: 120 * 60000, from: SnowflakeUtil.generate({ timestamp: now - 300 * 60000 }).toString() } });
  await auto.tick(client); await auto.tick(client);
  assert.deepEqual(messages.map(m => m.min), [600, 190, 50]);
  assert.equal(lectures, 1, 'pas de lecture tant que rien n’est à supprimer');
});

test('Shield : une sanction se garde dans l’historique et s’annule une seule fois', async () => {
  const dir = copieBot('Shield');
  const h = charge(dir, 'src/utils/history.js');
  const calls = [];
  const guild = { id: 'g', roles: { cache: new Map([['r', { editable: true }]]) }, members: { fetch: async () => member }, bans: { remove: async u => calls.push(`unban ${u}`) } };
  const member = { id: 'u', guild, timeout: async t => calls.push(`mute ${t}`), kick: async () => { throw new Error('refus'); }, roles: { cache: roles([{ id: 'r', editable: true }]), set: async () => { member.roles.cache.delete('r'); }, add: async r => calls.push(`rend ${r}`) } };
  const info = { module: 'flood', detail: 'x', channel: 'c' };
  const { id } = await h.punish(member, { type: 'mute', duration: 60000 }, 'x', info);
  assert.equal(await h.undo(guild, id, 'staff'), null);
  assert.match(await h.undo(guild, id, 'staff'), /Déjà annulée/);
  const derank = await h.punish(member, { type: 'derank' }, 'x', info);
  assert.equal(await h.undo(guild, derank.id, 'staff'), null);
  assert.deepEqual(calls, ['mute 60000', 'mute null', 'rend r']);
  assert.equal((await h.punish(member, { type: 'kick' }, 'x', info)).id, null, 'une sanction ratée ne se garde pas');
});

test('Blacklist : à la fin de la durée, seuls les bans du bot sont levés', async () => {
  const dir = copieBot('Blacklist');
  const temps = charge(dir, 'src/temps.js');
  assert.equal(temps.parse('30j'), 30 * 86400000);
  for (const faux of ['spam', '30', '5m', '999mois', undefined]) assert.equal(temps.parse(faux), null);
  const calls = [];
  const guild = (nom, par) => [nom, { bans: { fetch: async () => ({}), remove: async () => calls.push(nom) }, fetchAuditLogs: async () => ({ entries: new Collection([['1', { targetId: 'u', executorId: par }]]) }) }];
  const client = { user: { id: 'bot' }, db: { u: { until: 1 }, v: {}, w: { until: Date.now() + 1e6 } }, saveDB() {}, guilds: { cache: new Map([guild('a', 'bot'), guild('b', 'admin')]) } };
  await temps.tick(client);
  assert.deepEqual(Object.keys(client.db), ['v', 'w']);
  assert.deepEqual(calls, ['a']);
});

test('Giveaway : un gagnant qui ne réclame pas est remplacé, les autres gardent leur lot', async () => {
  const dir = copieBot('Giveaway');
  const g = charge(dir, 'src/giveaway.js'), conf = charge(dir, 'src/panelstore.js');
  const ch = { id: 'c', isTextBased: () => true, send: async () => ({ id: 'm', react: async () => {}, delete: async () => {} }), messages: { fetch: async () => null } };
  const guild = { id: 'g', channels: { cache: new Map([['c', ch]]) }, members: { fetch: async id => ({ id, user: { createdTimestamp: 0 }, roles: { cache: new Map() } }) } };
  const client = { ws: { destroyed: true }, guilds: { cache: new Map([['g', guild]]) } };
  conf.get('g').claimMs = 3600000;
  const gw = await g.create(client, guild, { id: 'h' }, { channel: ch, mode: 'button', prize: 'Nitro', winnersCount: 2, durationMs: 1000 });
  gw.participants = ['1', '2', '3'];
  await g.endGiveaway(client, gw);
  const [a, b] = gw.winners;
  gw.claim.done.push(a);
  gw.claim.until = 1;
  await g.tick(client);
  assert.ok(gw.winners.includes(a) && !gw.winners.includes(b) && gw.winners.length === 2);
  gw.claim.until = 1;
  await g.tick(client);
  assert.deepEqual(gw.winners, [a], 'plus personne à tirer : le gagnant qui a réclamé reste');
});

test('Voice Master : les accès retenus s’ajoutent à ceux de la catégorie', () => {
  const dir = copieBot('Voice Master');
  const { applyPrefs } = charge(dir, 'src/lib/tempvoc.js');
  const F = PermissionsBitField.Flags;
  const o = applyPrefs([{ id: 'g', type: 0, allow: F.Connect, deny: 0n }], 'g', 'moi', 'bot', { privacy: 'private', allow: ['ami', 'moi'], block: ['lourd'] });
  const de = id => o.find(x => x.id === id);
  assert.ok(new PermissionsBitField(de('g').deny).has([F.Connect, F.ViewChannel]) && !new PermissionsBitField(de('g').allow).has(F.Connect));
  assert.ok(new PermissionsBitField(de('ami').allow).has(F.Connect) && new PermissionsBitField(de('lourd').deny).has(F.Connect));
  assert.equal(de('moi'), undefined);
});

test('Sanction : les sanctions sont comptées par modérateur et par période', () => {
  const dir = copieBot('Sanction');
  const { count } = charge(dir, 'commands/staffstats.js');
  const id = jours => `s${(Date.now() - jours * 86400000).toString(36)}ab12`;
  const db = { sanctions: { u: [{ id: id(1), type: 'Mute', moderator: 'm' }, { id: id(20), type: 'Kick', moderator: 'm' }], v: [{ date: '01/02/2024', type: 'Warn', moderator: 'n' }] } };
  assert.deepEqual([7, 30, 0].map(j => [...count(db, j).values()].reduce((s, x) => s + x.total, 0)), [1, 2, 3]);
});

test('Musique V2 : la suite automatique ne rejoue pas la même chanson et s’arrête sans auditeur', async () => {
  const dir = copieBot('Musique V2');
  const lavalink = charge(dir, 'src/lavalink.js');
  const piste = (identifier, title) => ({ info: { identifier, title, author: 'A', sourceName: 'youtube', duration: 200000 } });
  lavalink.related = async () => [piste('a', 'Titre'), piste('b', 'Titre (Clip)'), piste('c', 'Autre')];
  lavalink.attach = () => null; lavalink.getManager = () => null;
  const music = charge(dir, 'src/music.js');
  const salon = { id: 'v', members: [{ user: { bot: false } }] };
  music.attach({ user: { id: 'bot', username: 'Musique' }, guilds: { cache: new Map([['g', { id: 'g', channels: { cache: new Map([['v', salon]]) } }]]) } });
  const file = [];
  const player = { guildId: 'g', voiceChannelId: 'v', queue: { tracks: file, previous: [], add: async t => file.push(t) } };
  music.states.set('g', { player, destroyed: false });
  await music.autoPlay(player, piste('a', 'Titre'));
  assert.equal(file.length, 0, 'éteinte par défaut');
  music.setRadio('g', true);
  await music.autoPlay(player, piste('a', 'Titre'));
  assert.deepEqual(file.map(t => t.info.title), ['Autre']);
  file.length = 0; salon.members = [];
  await music.autoPlay(player, piste('z', 'Neuve'));
  assert.equal(file.length, 0);
});

test('Stats : les membres inactifs, sans les bots ni les nouveaux', async () => {
  const dir = copieBot('Stats');
  const jour = d => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
  require('fs').writeFileSync(path.join(dir, 'data/stats.json'), JSON.stringify({ guilds: { g: { days: { [jour(40)]: { u: { b: [1, 0, 0] } }, [jour(2)]: { u: { a: [9, 0, 0] } } }, months: {}, tot: {} } } }));
  const { C } = charge(dir, 'src/cmds.js');
  const m = (id, jours, bot = false) => [id, { id, user: { bot }, joinedTimestamp: Date.now() - jours * 86400000 }];
  const cache = new Collection([m('a', 300), m('b', 300), m('neuf', 3), m('robot', 300, true)]);
  const t = texte(await C.inactifs.build({ id: 'g', name: 'S', memberCount: 4, members: { cache } }, { by: 'a', p: '30', pg: '0' }, 'S?'));
  assert.match(t, /<@b>/);
  assert.doesNotMatch(t, /<@(a|neuf|robot)>/);
});
