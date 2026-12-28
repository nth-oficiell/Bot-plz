// Le comportement des fonctions qui font mal quand elles cassent : sanctions, tirages, suppressions, accès.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection, PermissionsBitField, SnowflakeUtil } = require('discord.js');
const { copieBot, texte } = require('./outils');

const charge = (dir, f) => require(path.join(dir, f));
const roles = list => new Collection(list.map(r => [r.id, r]));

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

test('Stats : la carte d’un membre (S?u) se dessine sur ses quatre pages, même sans données', async () => {
  const dir = copieBot('Stats');
  const jour = new Date().toISOString().slice(0, 10);
  require('fs').writeFileSync(path.join(dir, 'data/stats.json'), JSON.stringify({ guilds: { g: { days: { [jour]: { u: { a: [9, 200, 0] }, c: {}, uc: { a: { t: [9, 0], v: [0, 200], parti: [1, 0] } } } }, months: {}, tot: {} } } }));
  const { hasNoto, measure } = charge(dir, 'src/toile.js');
  for (const ch of ['é', '💬', '🏠', '✨', '#']) assert.ok(hasNoto(ch), ch);
  for (const ch of ['日', '\ue4ac', '\ufe0f']) assert.ok(!hasNoto(ch), 'pas de carré vide');
  assert.ok(measure('💬', 20, 'n7') > 10);
  const { C } = charge(dir, 'src/cmds.js');
  const cache = new Map(), g = { id: 'g', name: 'S', client: { users: { cache: new Map() } }, members: { cache, fetch: async () => null }, channels: { cache: new Map([['t', { name: '💬・chat' }], ['v', { name: '日本' }]]) } };
  for (const id of ['a', 'vide']) cache.set(id, { id, guild: g, displayName: id === 'a' ? 'Léa 👑' : '日本', user: { id, username: 'lea' }, joinedTimestamp: Date.now(), displayAvatarURL: () => null });
  for (const m of ['a', 'vide']) for (const page of ['g', 'm', 'v', 'r']) {
    const { files } = await C.stats.build(g, { by: 'a', m, page });
    const png = files[0].attachment;
    assert.deepEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ['PNG', 1800, 954]);
  }
  // Les cartes du serveur gardent leur police et se dessinent toujours.
  Object.assign(g, { memberCount: 2, createdTimestamp: 0, iconURL: () => null, fetch: async () => g, voiceStates: { cache: new Collection() } });
  const { guild, top } = charge(dir, 'src/render.js');
  for (const png of [await guild(g), await guild(g, 's'), await top(g, { kind: 'm', days: 7, size: 5, label: '7 jours' })]) assert.equal(png.readUInt32BE(20), 1020);
});

test('Stats : S?fond change le fond des images, réservé au staff, sans jamais ouvrir un lien inconnu', async () => {
  const dir = copieBot('Stats', { prefix: 'S?' }), sent = [], demandes = [];
  const fond = charge(dir, 'src/fond.js'), run = charge(dir, 'src/run.js'), { toile } = charge(dir, 'src/toile.js');
  const rouge = toile(40, 24); rouge.box(0, 0, 40, 24, '#ff0000');
  const image = await rouge.png(), vrai = globalThis.fetch;
  globalThis.fetch = async url => { demandes.push(url); return { ok: true, headers: new Map(), arrayBuffer: async () => image.buffer.slice(image.byteOffset, image.byteOffset + image.length) }; };
  try {
    const cache = new Map(), g = { id: 'g', name: 'S', client: { users: { cache: new Map() } }, members: { cache, fetch: async () => null }, channels: { cache: new Map() }, bannerURL: () => null, fetch: async () => g };
    const channel = { id: 'c', send: async p => { sent.push(p); }, sendTyping: async () => {}, messages: { fetch: async () => null } };
    const dit = async (content, { staff = true, fichier } = {}) => {
      const m = { id: 'a', guild: g, displayName: 'Léa', user: { id: 'a', username: 'lea' }, joinedTimestamp: 1, displayAvatarURL: () => null, permissions: { has: () => staff } };
      cache.set('a', m);
      await run.prefix({ id: '1', content, author: { id: 'a' }, member: m, guild: g, channel, client: {}, attachments: new Collection(fichier ? [['x', { contentType: 'image/png', url: fichier, proxyURL: fichier, width: 4000, height: 2000 }]] : []), embeds: [] }, {});
      return texte(sent.at(-1));
    };
    assert.match(await dit('S?fond violet', { staff: false }), /Gérer le serveur/);
    assert.equal(fond.get('g').kind, 'origine');
    assert.match(await dit('S?fond', { fichier: 'https://media.discordapp.net/attachments/1/2/a.png?ex=1' }), /Image envoyée/);
    assert.deepEqual(demandes, ['https://media.discordapp.net/attachments/1/2/a.png?ex=1&format=png&width=1360&height=680']);
    // Le fond est bien peint, et l'image reste un PNG à la bonne taille.
    const c = toile(1200, 636);
    assert.equal(await fond.paint(c, g, { w: 1200, h: 636, color: '#181818' }), true);
    assert.ok(c.d[0] > 150 && c.d[1] < 40, 'rouge à 70 % sur du sombre');
    assert.equal(sent.at(-1).files[0].attachment.readUInt32BE(20), 954);
    assert.match(await dit('S?fond #123456'), /#123456/);
    assert.match(await dit('S?fond bleu nuit'), /bleu nuit/);
    assert.match(await dit('S?fond bannière'), /pas de bannière/);
    demandes.length = 0;
    for (const lien of ['http://127.0.0.1/a.png', 'https://discordapp.net.exemple.fr/a.png', 'https://exemple.fr/a.png']) assert.equal(fond.viaDiscord({ url: lien }), null);
    assert.match(await fond.saveImage('g', { url: 'http://169.254.169.254/a' }), /pièce jointe/);
    assert.deepEqual(demandes, []);
    assert.match(await dit('S?fond reset'), /Celui d’origine/);
    assert.equal(await fond.paint(toile(1200, 636), g, { w: 1200, h: 636, color: '#181818' }), false);
  } finally { globalThis.fetch = vrai; }
});

test('Giveaway : les conditions et les annonces réglées sur le site sont appliquées', async () => {
  const dir = copieBot('Giveaway');
  const g = charge(dir, 'src/giveaway.js'), sent = [], mp = [];
  const ch = { id: 'c', isTextBased: () => true, send: async p => { sent.push(p); return { id: 'm' }; }, messages: { fetch: async () => null } };
  const client = { ws: { destroyed: true }, panelConf: () => ({ gw: { block: ['interdit'], joinDays: 7, ping: 'annonce', winText: 'Bravo {gagnants} : {prix} sur {serveur}', dm: true, dmText: 'Ouvre un ticket' } }) };
  const membre = (id, role, jours) => ({ id, client, joinedTimestamp: Date.now() - jours * 86400000, user: { createdTimestamp: 0 }, roles: { cache: new Map([[role, {}]]) }, send: async p => mp.push([id, texte(p)]) });
  const gens = { vieux: membre('vieux', 'x', 30), neuf: membre('neuf', 'x', 1), bloque: membre('bloque', 'interdit', 30) };
  const guild = { id: 'g', name: 'Serveur', client, channels: { cache: new Map([['c', ch]]) }, roles: { cache: new Map([['annonce', {}]]) }, members: { fetch: async id => gens[id] } };
  client.guilds = { cache: new Map([['g', guild]]) };
  const gw = await g.create(client, guild, { id: 'h' }, { channel: ch, mode: 'button', prize: 'Nitro $&', winnersCount: 3, durationMs: 1000 });
  assert.match(texte(sent[0]), /depuis au moins 7 jours/);
  assert.deepEqual(sent[1].allowedMentions, { roles: ['annonce'] });
  gw.participants = Object.keys(gens);
  await g.endGiveaway(client, gw);
  assert.deepEqual(gw.winners, ['vieux']);
  assert.match(texte(sent.at(-1)), /Bravo <@vieux> : Nitro \$& sur Serveur/);
  assert.equal(mp.length, 1);
  assert.match(mp[0][1], /Nitro \$&.*Serveur[^]*Ouvre un ticket/);
});

test('Voice Master : un salon créé suit les réglages du site, puis les choix de son propriétaire', async () => {
  const dir = copieBot('Voice Master');
  const { onVoiceState } = charge(dir, 'src/lib/tempvoc.js'), db = charge(dir, 'src/lib/db.js');
  const F = PermissionsBitField.Flags, faits = [], ecrits = [];
  const conf = { name: 'Chez {pseudo}', limit: 4, privacy: 'private', category: 'cat', bitrate: 384, welcome: 'Salut {pseudo}', panel: false, roles: ['vip'], max: 2, delay: 0 };
  const client = { user: { id: 'bot' }, panelConf: () => ({ tv: conf }) };
  const guild = { id: 'g', name: 'Serveur', maximumBitrate: 96000, roles: { cache: new Map([['vip', {}]]) }, members: { me: { id: 'bot' } } };
  const gen = { id: 'gen', guild, parent: null, userLimit: 0, bitrate: 64000, permissionsFor: () => new PermissionsBitField(PermissionsBitField.All), send: async p => { ecrits.push(texte(p)); return { delete: async () => {} }; } };
  guild.channels = { cache: new Map([['gen', gen], ['cat', { id: 'cat', permissionOverwrites: { cache: new Map() } }]]), create: async o => { faits.push(o); const c = { id: `s${faits.length}`, members: { size: 1 }, delete: async () => guild.channels.cache.delete(c.id), send: async p => ecrits.push(texte(p)) }; guild.channels.cache.set(c.id, c); return c; } };
  const entre = (id, role) => onVoiceState(client, { channelId: null }, { guild, channel: gen, channelId: 'gen', member: { id, displayName: id, user: { username: id }, roles: { cache: new Map([[role, {}]]) }, voice: { setChannel: async () => {} }, toString: () => `<@${id}>` } });
  db.get().generators.g = 'gen';
  await entre('lea', 'aucun');
  assert.equal(faits.length, 0, 'sans le rôle, pas de salon');
  await entre('lea', 'vip');
  assert.deepEqual([faits[0].name, faits[0].userLimit, faits[0].parent, faits[0].bitrate], ['Chez lea', 4, 'cat', 96000]);
  assert.ok(new PermissionsBitField(faits[0].permissionOverwrites.find(o => o.id === 'g').deny).has(F.ViewChannel));
  assert.match(ecrits.at(-1), /Salut <@lea>/, 'le mot d’accueil, sans le panneau');
  db.get().prefs = { tom: { name: 'Mon coin', limit: 0, privacy: 'public' } };
  await entre('tom', 'vip');
  assert.deepEqual([faits[1].name, faits[1].userLimit], ['Mon coin', 0]);
  await entre('zoe', 'vip');
  assert.equal(faits.length, 2, 'deux salons ouverts au maximum');
  Object.assign(conf, { max: 0, limit: 0 }); gen.userLimit = 5;
  await entre('zoe', 'vip');
  delete conf.limit;
  await entre('max', 'vip');
  assert.deepEqual(faits.slice(2).map(f => f.userLimit), [0, 5], '0 = sans limite, rien de réglé = la limite du générateur');
});

test('Ghost : /backup comparer dit ce qui revient, disparaît et change, sans rien modifier', async () => {
  const dir = copieBot('Ghost backup JS');
  const { compare } = charge(dir, 'src/compare.js');
  const salon = (name, type = 0, parent = null, more = {}) => ({ id: name + type + parent, name, type, position: 1, parent: parent && { name: parent }, topic: '', nsfw: false, rateLimitPerUser: 0, permissionOverwrites: { cache: new Map() }, ...more });
  const role = (id, name, permissions = 0n) => ({ id, name, permissions: { bitfield: permissions }, color: 0, hoist: false, mentionable: false, position: 1 });
  const col = list => ({ fetch: async () => {}, cache: new Map(list.map(x => [x.id, x])) });
  const guild = { id: 'g', channels: col([salon('general'), salon('info', 0, 'A'), salon('info', 0, 'B'), salon('nouveau'), salon('general', 2), salon('annonces')]), roles: col([role('g', '@everyone'), role('1', 'Membre'), role('2', 'Neuf')]) };
  const sauve = { modules: ['channels', 'roles', 'messages'], categories: [], roles: [{ name: 'Membre', permissions: '8' }, { name: 'Ancien', permissions: '0' }],
    channels: [{ name: 'general', type: 0 }, { name: 'info', type: 0, parentName: 'B', topic: 'Bonjour' }, { name: 'info', type: 0, parentName: 'A' }, { name: 'perdu', type: 0 }, { name: 'annonces', type: 5 }] };
  const r = await compare(guild, sauve);
  assert.deepEqual(r.back, ['**1 salon :** #perdu', '**1 rôle :** Ancien']);
  assert.deepEqual(r.lost, ['**2 salons :** #nouveau, general', '**1 rôle :** Neuf']);
  assert.deepEqual(r.changed, ['**2 salons :** #info (réglages), #annonces (type)', '**1 rôle :** Membre (permissions)']);
  assert.ok(r.wipes && r.keepsMessages && !r.same);
});

test('Manager : un membre est prévenu 3 jours avant la fin de son bot et le jour même, une fois chacun', async () => {
  const dir = copieBot('Manager');
  const store = charge(dir, 'src/store.js'), rappel = charge(dir, 'src/rappel.js'), prolonger = charge(dir, 'commands/prolonger.js');
  const J = 86400000, now = Date.now(), sent = [];
  const users = { fetch: async id => ({ send: async p => sent.push(`${id} ${texte(p).split('\n')[0]}`) }) };
  const bot = (ownerId, jours, more = {}) => store.add({ ownerId, product: 'Shield', months: 1, expiresAt: now + jours * J, token: null, ...more });
  const a = bot('loin', 10), b = bot('proche', 2);
  bot('fini', -0.5); bot('vieux', -40); bot('coupe', 1, { disabled: true });
  await rappel.tick({ users }, now); await rappel.tick({ users }, now);
  assert.deepEqual(sent, ["proche ## Ton bot s'arrête bientôt", 'fini ## Ton bot est arrêté']);
  sent.length = 0;
  const avant = b.expiresAt;
  let rep;
  await prolonger.execute({ user: { id: '1' }, client: { users }, options: { getInteger: k => ({ id: b.id, mois: 2 })[k] }, reply: async p => { rep = p; }, deferReply: async () => {}, editReply: async p => { rep = p; } });
  assert.match(texte(rep), /Bot prolongé[^]*2 mois/);
  assert.ok(b.expiresAt - avant > 58 * J && b.expiresAt - avant < 63 * J);
  await rappel.tick({ users }, b.expiresAt - J);
  assert.ok(sent.includes("proche ## Ton bot s'arrête bientôt"), 'un bot prolongé est prévenu à nouveau');
  await prolonger.execute({ user: { id: '2' }, client: { users }, options: { getInteger: () => a.id }, reply: async p => { rep = p; } });
  assert.match(texte(rep), /Accès refusé/);
});

test('Sanction : -raison corrige la bonne sanction, et seulement les siennes sans la perm 7', async () => {
  const dir = copieBot('Sanction');
  const db = charge(dir, 'utils/db.js'), { onMessage } = charge(dir, 'utils/prefix.js'), raison = charge(dir, 'commands/raison.js');
  const d = db.getDb(), cible = '100000000000000009';
  d.perms[1] = ['staff'];
  d.sanctions[cible] = [{ type: 'Warn', reason: 'un', moderator: 'autre', date: 'x' }, { type: 'Mute', reason: 'faute', moderator: 'moi', date: 'x' }];
  d.mutes[cible] = { reason: 'faute' };
  const client = { commands: new Map([['raison', raison]]), users: { fetch: async id => ({ id, username: 'cible' }) } };
  const dit = async content => { let r; await onMessage({ inGuild: () => true, content: content.replace('@c', `<@${cible}>`), author: { id: 'moi' }, member: { id: 'moi', roles: { cache: new Map([['staff', {}]]) }, permissions: new PermissionsBitField(0n) }, client, guild: { id: 'g', ownerId: 'x', roles: { cache: new Map() }, channels: { cache: new Map() } }, channel: { send: async p => { r = texte(p); } } }, client); return r; };
  const p = charge(dir, 'utils/prefix.js').prefix();
  assert.match(await dit(`${p}raison @c insultes répétées`), /Avant :\*\* faute[^]*Maintenant :\*\* insultes répétées/);
  assert.deepEqual([d.sanctions[cible][1].reason, d.mutes[cible].reason], ['insultes répétées', 'insultes répétées']);
  assert.match(await dit(`${p}raison @c 1 autre chose`), /tes propres raisons/);
  assert.match(await dit(`${p}raison @c 8 autre chose`), /de 1 à 2/);
  assert.match(await dit(`${p}raison @c avertissement spam`), /aucun avertissement/);
  assert.equal(d.sanctions[cible][0].reason, 'un');
});

test('Blacklist : la raison se corrige sans toucher au reste', async () => {
  const dir = copieBot('Blacklist');
  const cmd = charge(dir, 'src/commands/raison.js'), user = { id: '7', displayName: 'Léo', toString: () => '<@7>' };
  let saved = 0, out;
  const client = { db: { 7: { reason: 'fote', date: 1, authorId: '1', until: 99 } }, saveDB: () => saved++ };
  await cmd.executeSlash(client, { options: { getUser: () => user, getString: () => 'faute' }, reply: async p => { out = texte(p); } });
  assert.deepEqual(client.db[7], { reason: 'faute', date: 1, authorId: '1', until: 99 });
  assert.equal(saved, 1);
  assert.match(out, /Avant :\*\* fote/);
});
