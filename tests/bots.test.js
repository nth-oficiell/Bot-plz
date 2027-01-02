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

test('Giveaway : le nombre de participants du message suit les réactions', async () => {
  const dir = copieBot('Giveaway');
  const g = charge(dir, 'src/giveaway.js'), edits = [];
  const ch = { id: 'c', isTextBased: () => true, send: async () => ({ id: 'm1', react: async () => {}, delete: async () => {} }), messages: { fetch: async () => ({ id: 'm1', edit: async p => { edits.push(texte(p)); } }) } };
  const guild = { id: 'g', channels: { cache: new Map([['c', ch]]) }, emojis: { cache: new Map() }, members: { fetch: async () => null } };
  const client = { ws: { destroyed: true }, guilds: { cache: new Map([['g', guild]]) } };
  const gw = await g.create(client, guild, { id: 'h' }, { channel: ch, mode: 'reaction', prize: 'Nitro', winnersCount: 1, durationMs: 60000 });
  const reaction = { message: { id: 'm1', channel: ch }, emoji: { name: '🎉' }, client };
  await g.onReaction(reaction, { id: 'u1' }, true);
  await g.onReaction(reaction, { id: 'u2' }, true);
  await new Promise(r => setTimeout(r, 650));
  assert.equal(gw.participants.length, 2);
  assert.match(edits.at(-1), /Participants :\*\* 2/);
  await g.onReaction(reaction, { id: 'u2' }, false);
  await new Promise(r => setTimeout(r, 650));
  assert.match(edits.at(-1), /Participants :\*\* 1/);
});

test('Gestion : le giveaway est enregistré tout de suite et le bouton le retrouve après redémarrage', async () => {
  const dir = copieBot('Gestion');
  const giveaway = charge(dir, 'src/giveaway.js'), guildId = '800000000000000001';
  const ch = { id: 'c', isTextBased: () => true, send: async () => ({ id: 'm1', edit: async () => {}, delete: async () => {} }) };
  const gw = await giveaway.create({ guildId, user: { id: '1' }, client: { ws: { destroyed: true }, guilds: { cache: new Map() } } }, { channel: ch, prize: 'Nitro', durationMs: 60000, winnersCount: 1 });
  assert.equal(gw.messageId, 'm1');
  for (const key of Object.keys(require.cache)) if (key.startsWith(dir + path.sep)) delete require.cache[key];
  const give2 = require(path.join(dir, 'src/giveaway.js'));
  assert.equal(give2.list(guildId).length, 1, 'giveaway écrit sur le disque dès sa création');
  give2.list(guildId).length = 0;
  let reply = null, updated = null;
  const i = { customId: 'gw_join:abc', guildId, message: { id: 'm1' }, isButton: () => true, user: { id: '2' }, client: {}, member: { roles: { cache: { has: () => false } } }, memberPermissions: null,
    reply: async p => { reply = p; }, update: async p => { updated = p; }, followUp: async () => {} };
  assert.equal(await give2.onInteraction(i), true);
  assert.equal(reply, null, 'pas de « giveaway introuvable »');
  assert.ok(updated);
  assert.equal(give2.list(guildId)[0].participants[0], '2');
});

test('Gestion V4 : le bouton Participer retrouve le giveaway par son message', async () => {
  const dir = copieBot('Gestion V4');
  const giveaway = charge(dir, 'src/giveaway.js'), guildId = '800000000000000002';
  const ch = { id: 'c', isTextBased: () => true, send: async () => ({ id: 'm1', edit: async () => {}, delete: async () => {} }) };
  await giveaway.create({ guildId, user: { id: '1' }, client: { ws: { destroyed: true }, guilds: { cache: new Map() } } }, { channel: ch, prize: 'Nitro', durationMs: 60000, winnersCount: 1 });
  let reply = null, updated = null;
  const i = { customId: 'gw_join:abc', guildId, message: { id: 'm1' }, isButton: () => true, user: { id: '2' }, client: {}, member: { roles: { cache: { has: () => false } } }, memberPermissions: null,
    reply: async p => { reply = p; }, update: async p => { updated = p; }, followUp: async () => {} };
  assert.equal(await giveaway.onInteraction(i), true);
  assert.equal(reply, null);
  assert.ok(updated);
  assert.equal(giveaway.list(guildId)[0].participants[0], '2');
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

// ---------- Gestion : les panneaux (déban, absences, recrutement, rôles perso) ----------
function monde() {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`), P = PermissionsBitField.Flags;
  const client = { user: { id: 'bot' }, guilds: { cache: new Collection() }, emojis: { cache: new Collection() }, users: { fetch: async id => ({ id, send: async p => { mp.push([id, texte(p)]); } }) } }, mp = [];
  const serveur = (id, name, ownerId) => {
    const g = { id, name, ownerId, client, features: [], systemChannel: null, channels: { cache: new Collection() }, roles: { cache: new Collection() }, members: { cache: new Collection() }, bans: { liste: new Map(), fetch: async u => { if (!g.bans.liste.has(u)) throw Object.assign(new Error('x'), { code: 10026 }); return { reason: g.bans.liste.get(u) }; }, remove: async u => { g.bans.liste.delete(u); } } };
    g.role = (rid, nom, position, perms = 0n) => { const r = { id: rid, name: nom, position, guild: g, managed: false, editable: position < 50, permissions: new PermissionsBitField(perms), comparePositionTo: x => r.position - x.position, edit: async o => Object.assign(r, o), delete: async () => { g.roles.cache.delete(rid); }, setPosition: async p => { r.place = p; } }; g.roles.cache.set(rid, r); return r; };
    g.roles.create = async o => Object.assign(g.role(String(700 + g.roles.cache.size), o.name, 1), { cree: o });
    g.membre = (uid, perms = 0n, since = null, ...ids) => { const u = { id: uid, username: `m${uid}`, tag: `m${uid}`, bot: false, displayAvatarURL: () => 'x', send: async p => { mp.push([uid, texte(p)]); } }; const m = { id: uid, user: u, guild: g, displayName: `m${uid}`, permissions: new PermissionsBitField(perms), premiumSinceTimestamp: since, joinedTimestamp: 1e12, send: u.send, roles: { cache: new Collection(ids.map(r => [r, g.roles.cache.get(r)])), highest: { id: '50', position: perms ? 40 : 1 }, add: async r => { m.roles.cache.set(r.id || r, true); }, remove: async r => { m.roles.cache.delete(r.id || r); } } }; g.members.cache.set(uid, m); return m; };
    g.members.fetch = async u => { const m = g.members.cache.get(u); if (!m) throw Object.assign(new Error('x'), { code: 10007 }); return m; };
    g.salon = cid => { const ch = { id: cid, sent: [], send: async p => { ch.sent.push(p); return { id: `${cid}${ch.sent.length}` }; }, messages: { edit: async (mid, p) => { ch.edit = texte(p); } } }; g.channels.cache.set(cid, ch); return ch; };
    g.role(id, '@everyone', 0); g.role('50', 'Bot', 50); g.members.me = g.membre('bot', P.ManageRoles);
    client.guilds.cache.set(id, g);
    return g;
  };
  // Un clic, un choix de menu ou un formulaire rempli. Renvoie ce que le bot répond.
  const fait = async (m, customId, { values = [], champs = {}, message } = {}) => {
    const out = {}, dit = p => { out.p = p; out.t = texte(p); };
    const i = { customId, values, user: m.user, member: m, guild: m.guild, guildId: m.guild.id, client, message, memberPermissions: m.permissions, isButton: () => false, isStringSelectMenu: () => false, isRepliable: () => true, fields: { getTextInputValue: k => { if (!(k in champs)) throw new Error(`champ ${k}`); return champs[k]; }, fields: { get: k => (k in champs ? { value: champs[k] } : undefined) } }, reply: async p => dit(p), update: async p => dit(p), editReply: async p => dit(p), deferReply: async () => {}, deferUpdate: async () => {}, showModal: async x => { out.modal = x.toJSON(); } };
    await M('container').onInteraction(i);
    return out;
  };
  return { M, P, client, mp, serveur, fait };
}

test('Gestion : une demande de déban se fait depuis un autre serveur, et il faut pouvoir bannir là-bas pour l’accepter', async () => {
  const { M, P, mp, client, serveur, fait } = monde();
  const main = serveur('1000', 'Yensai', 'x'), deban = serveur('2000', 'Déban', 'y');
  const salon = deban.salon('s'), chef = deban.membre('10', P.ManageGuild | P.BanMembers), petit = deban.membre('11', P.ManageGuild | P.BanMembers), banni = deban.membre('20');
  main.membre('10', P.BanMembers); main.membre('11'); main.bans.liste.set('20', 'Spam');
  await fait(chef, 'ap_chan', { values: ['s'] });
  assert.match((await fait(petit, 'ap_target', { values: ['1000'] })).t, /Bannir des membres/);
  assert.match((await fait(chef, 'ap_target', { values: ['1000'] })).t, /Bans concernés :\*\* Yensai/);
  assert.match(texte({ components: [M('panneaux').view(deban, 'deban')] }), /^## ✨ Demande de Déban — Yensai\n+Tu as été banni et tu souhaites contester/);
  client.emojis.cache.set('1586755294825029803', {});
  assert.match(texte({ components: [M('panneaux').view(deban, 'deban')] }), /^## <:415018pastelwhitegavel:1586755294825029803> Demande/, 'l’emoji ne s’écrit que si le bot peut l’afficher');
  assert.match((await fait(deban.membre('21'), 'ap_ask')).t, /pas banni de \*\*Yensai/);
  assert.ok((await fait(chef, 'ap_ask')).modal, 'un administrateur peut essayer le panneau');
  // Sur le serveur des bans lui-même, un membre présent n'est pas banni.
  const present = main.membre('30'); M('store').get('1000', 'appeals', {}).channel = 's';
  assert.match((await fait(present, 'ap_ask')).t, /pas banni/);
  const form = await fait(banni, 'ap_ask');
  assert.equal(form.modal.components[0].component.value, 'Spam', 'la raison connue est déjà écrite');
  assert.match((await fait(banni, form.modal.custom_id, { champs: { reason: 'J’ai trop d’aura', why: 'Le goat tout simplement' } })).t, /Demande envoyée/);
  assert.match(texte(salon.sent[0]), /Nouvelle demande de déban\n+\*\*Utilisateur :\*\* <@20> \(`20`\)\n\*\*Raison du ban :\*\* J’ai trop d’aura\n.*Spam\n.*Yensai\n\n\*\*Explications :\*\*\nLe goat tout simplement/s);
  assert.match((await fait(banni, 'ap_ask')).t, /déjà envoyée/);
  const oui = 'ap_yes:2000:20', message = { id: 's1' };
  assert.match((await fait(petit, oui, { message })).t, /sur \*\*Yensai/);
  assert.ok(main.bans.liste.has('20'));
  assert.match((await fait(chef, oui, { message })).t, /Demande acceptée.*<@10>/);
  assert.ok(!main.bans.liste.has('20'));
  assert.match(mp.at(-1)[1], /Ton ban de \*\*Yensai\*\* est levé/);
  assert.match((await fait(chef, 'ap_no:2000:20', { message })).t, /déjà reçu une réponse/);
});

test('Gestion : absences et recrutement, du panneau à la réponse', async () => {
  const { M, P, mp, serveur, fait } = monde();
  const g = serveur('1000', 'Yensai', 'x'), salon = g.salon('s'), panneau = g.salon('p');
  g.role('30', 'Staff', 30, P.BanMembers); g.role('31', 'Absent', 5); g.role('45', 'Fondateur', 45, P.Administrator);
  const chef = g.membre('10', P.ManageGuild | P.ManageRoles), staff = g.membre('20', 0n, null, '30'), autre = g.membre('21');
  await fait(chef, 'abs_chan', { values: ['s'] }); await fait(chef, 'abs_staff', { values: ['30'] }); await fait(chef, 'abs_role', { values: ['31'] });
  assert.match((await fait(chef, 'abs_role', { values: ['45'] })).t, /Tu ne peux pas donner/, 'un rôle plus haut que le sien ne se donne pas par ce chemin');
  assert.match((await fait(autre, 'abs_go')).t, /réservé au staff/);
  assert.equal((await fait(staff, 'abs_go')).modal.components.length, 3);
  await fait(staff, 'abs_send', { champs: { start: 'Aujourd’hui', end: '2 heures', why: 'Tkt' } });
  assert.match(texte(salon.sent[0]), /Nouvelle absence déclarée\n+\*\*Membre :\*\* <@20> \(`20`\)\n\*\*Début :\*\* Aujourd’hui\n\*\*Retour prévu :\*\* 2 heures\n\*\*Raison :\*\* Tkt/);
  assert.ok(staff.roles.cache.has('31'));
  await fait(staff, 'abs_back');
  assert.match(texte(salon.sent[1]), /Retour d’absence/);
  assert.ok(!staff.roles.cache.has('31'));
  assert.match((await fait(staff, 'abs_back')).t, /pas d’absence/);

  await fait(chef, 'rec_chan', { values: ['s'] }); await fait(chef, 'rec_role', { values: ['30'] });
  assert.match((await fait(chef, 'pnx_pub:recrutement', { values: ['p'] })).t, /Panneau envoyé/);
  assert.match(texte(panneau.sent[0]), /actuellement \*\*ouvertes\*\*.*\[Postuler\].*Candidatures staff • Yensai/s);
  await fait(chef, 'rec_open', { values: ['no'] });
  assert.match(panneau.edit, /\*\*fermées\*\*/, 'le panneau déjà envoyé suit');
  assert.match((await fait(autre, 'rec_go')).t, /fermées/);
  await fait(chef, 'rec_open', { values: ['yes'] });
  assert.equal((await fait(autre, 'rec_go')).modal.components.length, 4);
  await fait(autre, 'rec_send', { champs: { a0: '18', a1: 'le soir', a2: 'non', a3: 'pour aider' } });
  assert.match(texte(salon.sent.at(-1)), /Nouvelle candidature staff.*<@21> \(`21`\).*pour aider/s);
  const message = { id: `s${salon.sent.length}` };
  assert.match((await fait(staff, 'rec_yes:21', { message })).t, /Gérer les rôles/);
  assert.match((await fait(chef, 'rec_yes:21', { message })).t, /acceptée par <@10>/);
  assert.ok(autre.roles.cache.has('30'));
  assert.match(mp.at(-1)[1], /Bienvenue dans l’équipe/);
  // Nom du serveur choisi : tous les panneaux le prennent, même ceux déjà envoyés. Vide : le vrai nom.
  assert.equal((await fait(chef, 'pnx_do:absences', { values: ['name'] })).modal.custom_id, 'pnx_n:absences');
  assert.match((await fait(chef, 'pnx_n:absences', { champs: { name: ' REGROUPEMENT  YENSAI ' } })).t, /Nom du serveur affiché :\*\* REGROUPEMENT YENSAI/);
  assert.match(panneau.edit, /Recrutement Staff — REGROUPEMENT YENSAI/);
  assert.match(texte({ components: [M('panneaux').view(g, 'roleperso')] }), /soutenir \*\*REGROUPEMENT YENSAI\*\*/);
  assert.match((await fait(autre, 'pnx_n:absences', { champs: { name: 'x' } })).t, /Gérer le serveur/);
  await fait(chef, 'pnx_n:absences', { champs: { name: '' } });
  assert.match(panneau.edit, /Recrutement Staff — Yensai/);
  // Texte modifié, puis remis comme au départ.
  await fait(chef, 'pnx_m:absences', { champs: { title: 'Congés {serveur}', body: 'Un texte', note: '' } });
  assert.equal(texte({ components: [M('panneaux').view(g, 'absences')] }).split('\n')[0], '## ✨ Congés Yensai');
  await fait(chef, 'pnx_do:absences', { values: ['raz'] });
  assert.match(texte({ components: [M('panneaux').view(g, 'absences')] }), /Absences Staff — Yensai.*Gestion des absences • Yensai/s);
});

test('Gestion : un rôle perso demande 2 boosts, n’a aucune permission et part avec le boost', async t => {
  const { M, P, serveur, fait } = monde(), rp = M('roleperso'), now = Date.now();
  t.mock.method(Date, 'now', () => (t.temps = (t.temps || now) + 5000)); // chaque clic arrive 5 secondes après le précédent
  const g = serveur('1000', 'Yensai', 'x'); g.role('30', 'Modérateur', 30, P.BanMembers); g.role('5', 'Niveau 5', 5);
  const chef = g.membre('10', P.ManageGuild), fan = g.membre('20', 0n, now), ami = g.membre('21'), autre = g.membre('22');
  const boost = (content = '') => rp.onMessage({ guild: g, type: 8, content, author: fan.user, member: fan, createdTimestamp: now });
  const form = (name, c1 = 'rose', c2 = '', emoji = '') => fait(fan, 'rp_form', { champs: { name, c1, c2, emoji } });
  boost();
  assert.match((await fait(fan, 'rp_open')).t, /\*\*2 boosts\*\*, et j’en ai compté \*\*1\*\*/);
  assert.match((await form('Pirate')).t, /2 boosts/, 'le formulaire vérifie aussi');
  boost();
  assert.match((await fait(fan, 'rp_open')).t, /pas encore de rôle perso/);
  for (const nom of ['Modérateur', '𝓐𝓭𝓶𝓲𝓷', 'niveau 5', 'discord.gg/x']) assert.doesNotMatch((await form(nom)).t, /est prêt/, nom);
  assert.match((await form('Étoile', 'arc-en-ciel')).t, /connais pas cette couleur/);
  assert.equal(g.roles.cache.size, 4);
  const fini = await form('Étoile', 'rose', '#8b5cf6', '🌸');
  assert.match(fini.t, /est prêt.*dégradé est gardé/s);
  assert.equal(fini.p.files.length, 1, 'un aperçu en image');
  const role = [...g.roles.cache.values()].at(-1);
  assert.deepEqual([role.cree.name, role.cree.permissions, role.cree.mentionable, role.cree.colors], ['🌸 Étoile', [], false, { primaryColor: 0xFF7AB6, secondaryColor: null }]);
  assert.equal(role.place, 2, 'juste sous le rôle du staff');
  assert.ok(fan.roles.cache.has(role.id));
  g.features = ['ENHANCED_ROLE_COLORS'];
  await form('Étoile', 'rose', '#8b5cf6');
  assert.equal(g.roles.cache.size, 5, 'toujours un seul rôle');
  assert.equal(role.colors.secondaryColor, 0x8b5cf6);
  // Un ami reçoit le rôle, et peut s'en débarrasser pour de bon.
  await fait(fan, 'rp_friends', { values: ['21'] });
  assert.ok(ami.roles.cache.has(role.id));
  await fait(ami, 'rp_do', { values: ['leave.20'] });
  assert.ok(!ami.roles.cache.has(role.id));
  assert.match((await fait(fan, 'rp_friends', { values: ['21'] })).t, /a retiré ton rôle/);
  assert.match((await fait(autre, 'rp_do', { values: ['make'] })).t, /réservé aux membres qui boostent/);
  // Fin du boost : le rôle part, puis un nouveau boost repart de zéro.
  const avant = { premiumSinceTimestamp: now }; fan.premiumSinceTimestamp = null;
  await rp.onMemberUpdate(avant, fan);
  assert.ok(!g.roles.cache.has(role.id));
  assert.equal(rp._test.conf('1000').users['20'].name, 'Étoile', 'les choix sont gardés');
  fan.premiumSinceTimestamp = now + 1e6;
  assert.equal(rp._test.count(fan), 1);
  await fait(chef, 'rp_s_allow', { values: ['20'] });
  assert.match((await fait(fan, 'rp_open')).t, /pas encore de rôle perso/);
});

test('Gestion : +dog renomme en « pseudo ( 🐕‍🦺 de … ) », +undog remet le pseudo d’avant', async () => {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`), P = PermissionsBitField.Flags;
  const dog = M('dog'), prefix = M('prefix'), slash = M('slash/index');
  assert.ok(slash.defs.dog && slash.defs.undog && slash.defs.dogrole, 'les commandes sont dans le catalogue');
  assert.match(prefix.describe('dog'), /^dog <membre>$/);
  assert.match(prefix.describe('undog'), /^undog <membre>$/);
  assert.match(prefix.describe('dogrole'), /^dogrole \[action\] \[role\]$/);
  const gid = '1000', CHIEN = '🐕‍🦺', nomChien = (pseudo, auteur) => `${pseudo} ( ${CHIEN} de ${auteur} )`;
  const rMod = { id: '30', name: 'Modérateur', position: 30 }, rMembre = { id: '31', name: 'Membre', position: 2 }, rChef = { id: '45', name: 'Chef', position: 45 }, rBot = { id: '50', name: 'Gestion', position: 50 };
  const guild = { id: gid, ownerId: 'owner', roles: { cache: new Collection([rMod, rMembre, rChef, rBot].map(r => [r.id, r])) } };
  const membres = {};
  const membre = (id, nom, list = [], perms = 0n, displayName = nom) => {
    const u = { id, username: nom, tag: nom, bot: false, displayName };
    const m = { id, user: u, guild, displayName, permissions: new PermissionsBitField(perms), roles: { cache: new Collection(list.map(r => [r.id, r])), highest: { position: Math.max(0, ...list.map(r => r.position)) } } };
    m.setNickname = async (nick, reason) => { m.nick = nick; m.nickname = nick ?? null; m.displayName = nick || displayName; m.raison = reason; };
    membres[id] = m;
    return m;
  };
  const bot = membre('bot', 'Gestion', [rBot], P.ManageNicknames);
  guild.members = { me: bot, fetch: async (id) => { const m = membres[id]; if (!m) throw new Error('absent'); return m; } };
  const chef = membre('10', 'Léa', [rMod]), simple = membre('11', 'Tom', [rMembre]), cible = membre('20', 'Paul', [rMembre]), haut = membre('21', 'Boss', [rChef]), resp = membre('30', 'Resp', [], P.ManageRoles);
  const lancer = async (m, { config = false, undo = false, membre: cibleId, action, role } = {}) => {
    let out = null;
    await (config ? dog.roles : undo ? dog.undo : dog.rename)({
      guild, guildId: gid, member: m, user: m.user,
      options: { getUser: () => (cibleId ? (membres[cibleId]?.user || { id: cibleId, bot: false }) : null), getString: () => action ?? null, getRole: () => role ?? null },
      reply: async (p) => { out = p; return p; },
    });
    return out;
  };
  const t = p => texte(p);
  // Réglage : uniquement avec « Gérer les rôles ».
  assert.match(t(await lancer(chef, { config: true, action: 'add', role: rMod })), /Gérer les rôles/);
  assert.deepEqual(dog.rolesOf(gid), []);
  assert.match(t(await lancer(resp, { config: true, action: 'add', role: rMod })), /Modérateur\*\* peut maintenant utiliser/);
  assert.deepEqual(dog.rolesOf(gid), ['30']);
  assert.match(t(await lancer(resp, { config: true, action: 'list' })), /<@&30>/);
  assert.match(t(await lancer(resp, { config: true, action: 'add', role: rMod })), /déjà utiliser/);
  // Sans le rôle : refus, rien n'est renommé.
  assert.match(t(await lancer(simple, { membre: '20' })), /pas un rôle autorisé/);
  assert.equal(cible.nick, undefined);
  // Avec le rôle : « Paul ( 🐕‍🦺 de Léa ) », en container sans couleur et avec l'emoji chien.
  const r = await lancer(chef, { membre: '20' });
  assert.equal(cible.nick, nomChien('Paul', 'Léa'));
  assert.equal(cible.raison, 'Léa : +dog');
  assert.deepEqual(dog.conf(gid).saved, { 20: null });
  assert.equal(r.components[0].toJSON().accent_color, undefined);
  assert.ok(r.flags & (1 << 15), 'container Components V2');
  assert.match(t(r), /^## 🐶 Chien/);
  assert.ok(t(r).includes(`<@20> s'appelle maintenant **${nomChien('Paul', 'Léa')}**.`));
  // Un membre de rang supérieur ou égal ne se renomme pas ; le bot a besoin de « Gérer les pseudos ».
  assert.match(t(await lancer(chef, { membre: '21' })), /rôle supérieur ou égal/);
  assert.equal(haut.nick, undefined);
  bot.permissions = new PermissionsBitField(0n);
  assert.match(t(await lancer(chef, { membre: '20' })), /Gérer les pseudos/);
  bot.permissions = new PermissionsBitField(P.ManageNicknames);
  const robot = membre('40', 'Robot', [rMembre]); robot.user.bot = true;
  assert.match(t(await lancer(chef, { membre: '40' })), /renommer un bot/);
  assert.match(t(await lancer(chef, { membre: '99' })), /pas sur le serveur/);
  assert.match(t(await lancer(chef, {})), /Utilisation : `\+dog @membre`/);
  // +undog retire le pseudo s'il n'y en avait pas avant, puis refuse si rien à annuler.
  assert.match(t(await lancer(simple, { undo: true, membre: '20' })), /pas un rôle autorisé/);
  const u1 = await lancer(chef, { undo: true, membre: '20' });
  assert.equal(cible.nick, null);
  assert.match(t(u1), /^## 🐾 Chien/);
  assert.match(t(u1), /Le pseudo de <@20> a été retiré\./);
  assert.deepEqual(dog.conf(gid).saved, {});
  assert.match(t(await lancer(chef, { undo: true, membre: '20' })), /n'a pas été renommé avec `\+dog`/);
  // +undog remet le pseudo d'avant, même si +dog est relancé avec un autre auteur.
  cible.displayName = 'Paul'; cible.nickname = 'Paul';
  await lancer(chef, { membre: '20' });
  assert.equal(cible.nick, nomChien('Paul', 'Léa'));
  assert.deepEqual(dog.conf(gid).saved, { 20: 'Paul' });
  const long = membre('12', 'X'.repeat(40), [rMod]);
  await lancer(long, { membre: '20' });
  assert.equal(cible.nick, nomChien('Paul', 'XXXXXXXXXX'), 'le pseudo de base revient et l’auteur est coupé');
  assert.ok(cible.nick.length <= 32);
  const u2 = await lancer(chef, { undo: true, membre: '20' });
  assert.equal(cible.nick, 'Paul');
  assert.match(t(u2), /<@20> a retrouvé le pseudo \*\*Paul\*\*\./);
  // Un pseudo de membre trop long est coupé pour tenir dans 32 caractères.
  const cibleLongue = membre('22', 'PseudoLong', [rMembre]);
  await lancer(long, { membre: '22' });
  assert.equal(cibleLongue.nick.length, 32);
  assert.match(cibleLongue.nick, /^PseudoLo \( 🐕‍🦺 de X{10} \)$/);
  // Retirer le rôle, puis tout vider. « +dogrole @rôle » ajoute directement.
  await lancer(resp, { config: true, action: 'remove', role: rMod });
  assert.match(t(await lancer(chef, { membre: '20' })), /Aucun rôle n'est autorisé/);
  assert.deepEqual(dog.rolesOf(gid), []);
  await lancer(resp, { config: true, role: rMod });
  assert.deepEqual(dog.rolesOf(gid), ['30']);
  assert.match(t(await lancer(resp, { config: true, action: 'clear' })), /Tous les rôles sont retirés/);
  assert.deepEqual(dog.rolesOf(gid), []);
  assert.match(t(await lancer(resp, { config: true, action: 'list' })), /Aucun rôle n'est autorisé/);
  assert.match(t(await lancer(resp, { config: true, action: 'nimporte' })), /Utilisation : `\+dogrole/);
  // Un administrateur peut toujours utiliser +dog et +undog.
  const admin = membre('50', 'Admin', [], P.Administrator);
  assert.ok(t(await lancer(admin, { membre: '20' })).includes(`<@20> s'appelle maintenant **${nomChien('Paul', 'Admin')}**`));
  assert.match(t(await lancer(admin, { undo: true, membre: '20' })), /a retrouvé le pseudo \*\*Paul\*\*/);
  // Les commandes passent aussi par le vrai chemin préfixe (catalogue, arguments, réponse).
  const envoi = [], message = (m, content) => ({ id: 'm1', content, guild, member: m, author: m.user, createdTimestamp: Date.now(), channel: { id: 'c', send: async p => { envoi.push(p); return { edit: async () => {} }; }, sendTyping: async () => {} }, client: { users: { fetch: async id => membres[id]?.user } }, attachments: { first: () => null } });
  await prefix.run(message(resp, '+dogrole add <@&30>'), 'dogrole', ['add', '<@&30>'], '+');
  assert.deepEqual(dog.rolesOf(gid), ['30']);
  await prefix.run(message(chef, '+dog <@20>'), 'dog', ['<@20>'], '+');
  assert.equal(cible.nick, nomChien('Paul', 'Léa'));
  assert.match(texte(envoi.at(-1)), /s'appelle maintenant \*\*/);
  await prefix.run(message(chef, '+undog <@20>'), 'undog', ['<@20>'], '+');
  assert.equal(cible.nick, 'Paul');
  assert.match(texte(envoi.at(-1)), /a retrouvé le pseudo \*\*Paul\*\*/);
});

test('Gestion : +protectrole retire le rôle aux membres hors whitelist, +wl les autorise', async () => {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`), P = PermissionsBitField.Flags;
  const sr = M('salonsroles'), store = M('store');
  assert.ok(sr.COMMANDS.includes('protectrole') && sr.COMMANDS.includes('wl'), 'les commandes sont connues');
  const gid = '1000';
  const mkRole = (id, name, position) => ({ id, name, position, managed: false, editable: true, permissions: new PermissionsBitField(0n), toString: () => `<@&${id}>` });
  const rProt = mkRole('70', 'VIP', 20), rFree = mkRole('71', 'Libre', 15), rMod = mkRole('30', 'Modérateur', 30), rBot = mkRole('50', 'Gestion', 50);
  const guild = { id: gid, ownerId: 'owner', roles: { cache: roles([rProt, rFree, rMod, rBot]) }, client: { user: { id: 'bot' } } };
  const membres = {};
  const membre = (id, list = [], perms = 0n) => {
    const u = { id, username: `u${id}`, tag: `u${id}`, bot: false };
    const cache = new Collection(list.map(r => [r.id, r]));
    const m = { id, user: u, guild, displayName: `u${id}`, permissions: new PermissionsBitField(perms), roles: { cache, highest: { position: Math.max(0, ...list.map(r => r.position)) } } };
    m.toString = () => `<@${id}>`;
    m.roles.remove = async (rid, reason) => { cache.delete(rid); (m.retraits ||= []).push({ rid, reason }); return m; };
    m.roles.add = async (r, reason) => { cache.set(r.id, r); (m.ajouts ||= []).push({ rid: r.id, reason }); return m; };
    membres[id] = m;
    return m;
  };
  const bot = membre('bot', [rBot], P.ManageRoles);
  const chef = membre('10', [rMod], P.ManageRoles), simple = membre('11'), cible = membre('20'), wlMembre = membre('21');
  guild.members = { me: bot, fetch: async id => { const m = membres[id]; if (!m) throw new Error('absent'); return m; } };
  const envoi = [];
  const message = (m, content) => ({ id: 'm1', content, guild, member: m, author: m.user, createdTimestamp: Date.now(), channel: { id: 'c', send: async p => { envoi.push(p); return { edit: async () => {} }; }, sendTyping: async () => {} }, client: { users: { fetch: async id => membres[id]?.user } }, attachments: { first: () => null } });
  const run = async (m, cmd, ...args) => { envoi.length = 0; await sr.run(message(m, `+${cmd} ${args.join(' ')}`), cmd, args); return texte(envoi.at(-1)); };
  const conf = () => store.peek(gid, 'salonsroles');
  const maj = (m) => sr.onUpdate({ partial: false, roles: { cache: new Collection() }, premiumSince: null }, m);
  const ajoute = (m, role) => m.roles.cache.set(role.id, role);
  // Réglage réservé à « Gérer les rôles ».
  assert.match(await run(simple, 'protectrole', '<@&70>'), /pas la permission/);
  assert.deepEqual(conf()?.protectrole || [], []);
  // +protectrole @rôle protège le rôle ; +protectrole seul montre la liste.
  assert.match(await run(chef, 'protectrole', '<@&70>'), /est maintenant protégé/);
  assert.deepEqual(conf().protectrole, ['70']);
  assert.match(await run(chef, 'protectrole', '<@&70>'), /déjà protégé/);
  assert.match(await run(chef, 'protectrole'), /<@&70>/);
  // Hors whitelist : le rôle protégé est retiré dès qu'il est reçu, un rôle normal reste.
  ajoute(cible, rProt); ajoute(cible, rFree);
  await maj(cible);
  assert.equal(cible.roles.cache.has('70'), false);
  assert.equal(cible.roles.cache.has('71'), true, 'un rôle non protégé reste');
  assert.equal(cible.retraits.length, 1);
  assert.match(cible.retraits[0].reason, /protégé.*hors whitelist/);
  // Un rôle protégé au-dessus du bot n'est pas retiré et ne fait pas planter le bot.
  const rHaut = mkRole('72', 'Haut', 90); rHaut.editable = false;
  guild.roles.cache.set('72', rHaut);
  conf().protectrole.push('72'); store.save(); ajoute(cible, rHaut);
  await maj(cible);
  assert.equal(cible.roles.cache.has('72'), true, 'rôle au-dessus du bot : impossible à retirer');
  conf().protectrole = conf().protectrole.filter(id => id !== '72'); store.save();
  cible.roles.cache.delete('72');
  // +wl add @membre autorise le membre ; +wl list et +wl @membre (sans add) marchent aussi.
  assert.match(await run(chef, 'wl', 'add', '<@21>'), /<@21> est dans la whitelist/);
  assert.deepEqual(conf().wl, ['21']);
  assert.match(await run(chef, 'wl', 'add', '<@21>'), /déjà dans la whitelist/);
  assert.match(await run(chef, 'wl', 'list'), /<@21>/);
  ajoute(wlMembre, rProt);
  await maj(wlMembre);
  assert.equal(wlMembre.roles.cache.has('70'), true, 'membre whitelisté garde le rôle');
  assert.equal(wlMembre.retraits, undefined);
  assert.match(await run(chef, 'wl', '<@22>'), /<@22> est dans la whitelist/);
  assert.deepEqual(conf().wl, ['21', '22']);
  assert.match(await run(chef, 'wl', 'remove', '<@21>'), /n'est plus dans la whitelist/);
  await maj(wlMembre);
  assert.equal(wlMembre.roles.cache.has('70'), false, 'retiré de la whitelist : le rôle part');
  assert.match(await run(chef, 'wl', 'remove', '<@21>'), /n'est pas dans la whitelist/);
  assert.match(await run(chef, 'wl', 'clear'), /vidée/);
  assert.deepEqual(conf().wl, []);
  // Le propriétaire du serveur garde toujours le rôle.
  const proprio = { id: guild.ownerId, user: { id: guild.ownerId, username: 'owner', tag: 'owner', bot: false }, guild, displayName: 'owner', roles: { cache: roles([rProt]), highest: { position: 100 } } };
  proprio.roles.remove = async () => { proprio.retire = true; };
  await maj(proprio);
  assert.equal(proprio.retire, undefined);
  // +addrole refuse un rôle protégé à un membre hors whitelist, mais l'accepte à un membre whitelisté.
  assert.match(await run(chef, 'addrole', '<@20>', '<@&70>'), /rôle protégé.*pas dans la whitelist/);
  assert.match(await run(chef, 'wl', 'add', '<@21>'), /est dans la whitelist/);
  assert.match(await run(chef, 'addrole', '<@21>', '<@&70>'), /<@&70> ajouté à <@21>/);
  assert.equal(wlMembre.roles.cache.has('70'), true);
  // À l'arrivée, un membre hors whitelist qui porte un rôle protégé le perd aussi.
  const arrivant = membre('23', [rProt]);
  await sr.onJoin(arrivant);
  assert.equal(arrivant.roles.cache.has('70'), false);
  // remove puis clear.
  assert.match(await run(chef, 'protectrole', 'remove', '<@&70>'), /n'est plus protégé/);
  assert.deepEqual(conf().protectrole, []);
  assert.match(await run(chef, 'protectrole', 'remove', '<@&70>'), /pas dans la liste/);
  ajoute(cible, rProt);
  await maj(cible);
  assert.equal(cible.roles.cache.has('70'), true, 'rôle retiré de la protection : il reste');
  await run(chef, 'protectrole', '<@&70>');
  assert.match(await run(chef, 'protectrole', 'clear'), /Tous les rôles protégés/);
  assert.deepEqual(conf().protectrole, []);
});

test('Gestion : les emojis perso marchent tout de suite, même pendant la création des nouveaux', async () => {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`);
  const app = M('appemojis');
  const fake = (id, name) => { const e = { id, name, animated: false }; e.toString = () => `<:${name}:${id}>`; return e; };
  let release;
  const gate = new Promise(r => { release = r; });
  const created = [], atts = [];
  const client = {
    application: { emojis: {
      fetch: async () => [fake('900', 'gl_home'), fake('901', 'gl_person')],
      create: async ({ name, attachment }) => {
        created.push(name); atts.push(attachment);
        if (name === 'gl_dog') await gate;
        if (name === 'gl_bone') throw Object.assign(new Error('Maximum number of emojis reached'), { code: 30008 });
        return fake(String(1000 + created.length), name);
      },
    } },
    rest: { request: async o => o },
  };
  const send = content => client.rest.request({ fullRoute: '/channels/1/messages', body: { content } });
  const fin = app.install(client);
  await new Promise(r => setImmediate(r));
  // Les anciens emojis marchent déjà pendant que gl_dog se crée.
  const avant = (await send('🏠 👤')).body.content;
  assert.match(avant, /<:gl_home:900>/);
  assert.match(avant, /<:gl_person:901>/);
  assert.equal(created[0], 'gl_dog');
  assert.ok(atts[0].startsWith('data:image/png;base64,'));
  release();
  await fin;
  const apres = (await send('🐶 🐾 🐕‍🦺 🦴')).body.content;
  assert.match(apres, /<:gl_dog:\d+> <:gl_paw:\d+> <:gl_dog:\d+> 🦴/);
  assert.equal(created.at(-1), 'gl_bone', 'arrêt à la limite d’emojis');
});

test('Gestion : « Créer la configuration » crée les salons une seule fois, et cache ceux du staff', async () => {
  const { M, P, serveur, fait } = monde(), g = serveur('1000', 'Yensai', 'x');
  g.role('30', 'Modo', 30, P.BanMembers); g.role('31', 'Membre', 2); g.role('45', 'Fondateur', 45, P.Administrator);
  const chef = g.membre('10', P.ManageGuild | P.ManageChannels), petit = g.membre('11', P.ManageGuild), clic = (m, id) => fait(m, id);
  let refus = null; const crees = [];
  g.channels.create = async o => { if (refus === o.name) throw new Error('refus'); const ch = Object.assign(g.salon(`c${crees.length}`), o); crees.push(ch); return ch; };
  assert.match((await clic(chef, 'pnx_auto:absences')).t, /me manque la permission « Gérer les salons »/);
  g.members.me.permissions = new PermissionsBitField(P.ManageChannels | P.ManageRoles | P.ViewChannel | P.SendMessages);
  assert.match((await clic(petit, 'pnx_auto:absences')).t, /Il faut la permission « Gérer les salons »/);
  assert.equal(crees.length, 0);
  // Une création coupée en route reprend sans rien refaire en double.
  refus = 'panneau-absences';
  assert.match((await clic(chef, 'pnx_auto:absences')).t, /arrêté en route/);
  refus = null;
  await clic(chef, 'pnx_auto:absences');
  assert.deepEqual(crees.map(c => c.name), ['Panneaux', 'absences-staff', 'panneau-absences']);
  const [cat, staff, panneau] = crees, regle = (ch, id) => ch.permissionOverwrites.find(o => o.id === id);
  assert.ok(staff.parent === cat.id && panneau.parent === cat.id);
  assert.ok(regle(staff, '1000').deny.includes(P.ViewChannel) && regle(staff, '30').allow.includes(P.ViewChannel));
  assert.ok(!regle(staff, '31') && !regle(staff, '45'), 'ni les membres, ni les administrateurs en double');
  assert.match(texte(panneau.sent[0]), /Absences Staff — Yensai/);
  assert.equal(M('absences').conf('1000').channel, staff.id);
  assert.equal(g.roles.cache.get(M('absences').conf('1000').role).name, 'Absent');
  // Les quatre d'un coup : le reste est créé, les absences sont gardées.
  const tout = await clic(chef, 'pnx_all:recrutement');
  assert.deepEqual(crees.slice(3).map(c => c.name), ['demandes-deban', 'demande-de-deban', 'candidatures', 'recrutement-staff', 'roles-perso']);
  assert.match(tout.t, /Créé : .*choisir le rôle/s);
  assert.ok(!regle(crees.at(-1), '1000').deny.includes(P.ViewChannel), 'le panneau des membres reste visible');
  assert.equal(M('appel').conf('1000').on, true);
  assert.match((await clic(chef, 'pnx_all:recrutement')).t, /Tout était déjà en place/);
  assert.equal(crees.length, 8);
});

// Un serveur avec les vraies classes de discord.js : seules les requêtes sont fausses. `salons` : [nom, type, parent, permissions].
function vraiServeur(M, nom, { salons = [], roles = [], bots = [] } = {}) {
  const { Client, GatewayIntentBits: I, Routes } = require('discord.js');
  const client = new Client({ intents: [I.Guilds, I.GuildMembers] }), gid = '100000000000000000', moi = '100000000000000001', B = PermissionsBitField.Flags;
  let n = 0n; const id = () => String(200000000000000000n + ++n), envois = [], supprimes = [], requetes = [];
  const user = (uid, username, bot = false) => ({ id: uid, username, discriminator: '0', global_name: null, avatar: null, bot });
  const brut = (o, cid = id()) => ({ id: cid, guild_id: gid, type: 0, position: Number(n), parent_id: null, permission_overwrites: [], topic: null, nsfw: false, ...o });
  client.user = new (require('discord.js').ClientUser)(client, user(moi, 'Gestion', true));
  const base = B.ViewChannel | B.SendMessages | B.Connect | B.Speak | B.ReadMessageHistory;
  const role = (rid, name, position, perms) => ({ id: rid, name, color: 0, colors: { primary_color: 0 }, hoist: false, position, permissions: String(perms), managed: false, mentionable: false, flags: 0 });
  const listeRoles = [role(gid, '@everyone', 0, base), role('100000000000000002', 'Gestion', 40, B.Administrator), ...roles.map(([rid, name, position, perms = 0n]) => role(rid, name, position, perms))];
  const ids = {};
  const liste = salons.map(([name, type = 0, parent, over = []]) => { const c = brut({ name, type, parent_id: ids[parent] || null, permission_overwrites: over.map(([oid, allow, deny]) => ({ id: oid, type: 0, allow: String(allow), deny: String(deny) })) }); ids[name] = c.id; return c; });
  const membre = (u, r = []) => ({ user: u, roles: r, joined_at: new Date(0).toISOString(), deaf: false, mute: false, flags: 0 });
  const g = client.guilds._add({ id: gid, name: nom, owner_id: '100000000000000009', member_count: 12, features: [], roles: listeRoles, channels: liste, emojis: [], stickers: [], premium_subscription_count: 2,
    members: [membre(client.user.toJSON ? user(moi, 'Gestion', true) : null, ['100000000000000002']), ...bots.map((b, k) => membre(user(`30000000000000000${k}`, b, true)))] });
  let refus = null;
  client.rest.request = async ({ method, fullRoute, body }) => {
    requetes.push(`${method} ${fullRoute}`);
    const [, , a, quoi, b] = fullRoute.split('/');
    if (method === 'POST' && fullRoute === Routes.guildChannels(gid)) {
      if (refus && body.name === refus) throw Object.assign(new Error('refus'), { code: 50013 });
      return brut({ ...body, permission_overwrites: (body.permission_overwrites || []).map(o => ({ ...o, allow: String(o.allow || 0), deny: String(o.deny || 0) })) });
    }
    if (method === 'POST' && fullRoute === Routes.guildRoles(gid)) return role(id(), body.name, 1, 0);
    if (method === 'POST' && quoi === 'messages') { const m = { id: id(), channel_id: a, author: user(moi, 'Gestion', true), content: '', timestamp: new Date().toISOString(), embeds: [], attachments: [], mentions: [], mention_roles: [], components: body.components || [], type: 0, flags: body.flags || 0 }; envois.push([a, texte(body), m.id]); return m; }
    if (method === 'DELETE' && quoi === 'messages') { supprimes.push(b); return; }
    if (method === 'DELETE') { supprimes.push(a); const c = g.channels.cache.get(a); return { ...brut({ name: c?.name || '', type: c?.type || 0 }, a) }; }
    if (method === 'PATCH' && quoi === undefined) return brut({ ...g.channels.cache.get(a).toJSON(), parent_id: g.channels.cache.get(a).parentId, permission_overwrites: [], ...body }, a);
    if (method === 'GET' && quoi === 'messages') { if (supprimes.includes(b) || !envois.some(e => e[2] === b)) throw Object.assign(new Error('x'), { code: 10008 }); return { id: b, channel_id: a, author: user(moi, 'Gestion', true), content: '', timestamp: new Date().toISOString(), embeds: [], attachments: [], mentions: [], mention_roles: [], components: [], type: 0, flags: 0 }; }
    return [];
  };
  const pages = [], dit = p => { pages.push(texte(p)); pages.brut = p; };
  // Un clic, un menu ou le formulaire, par le vrai aiguillage des boutons.
  const clic = async (customId, { values = [], champs = {}, droits = B.Administrator } = {}) => {
    const i = { customId, values, user: { id: '55', tag: 'chef' }, member: { id: '55' }, guild: g, guildId: gid, client, memberPermissions: new PermissionsBitField(droits), isButton: () => false, isStringSelectMenu: () => false, isRepliable: () => true,
      fields: { getTextInputValue: k => champs[k], getRadioGroup: k => champs[k] }, reply: async p => dit(p), update: async p => dit(p), editReply: async p => dit(p), deferUpdate: async () => {}, showModal: async m => { pages.modal = m.toJSON(); } };
    await M('container').onInteraction(i);
    return pages.at(-1);
  };
  const salon = name => g.channels.cache.find(c => c.name === name);
  return { g, gid, B, clic, salon, envois, supprimes, requetes, pages, ids, refuse: nomRefuse => { refus = nomRefuse; } };
}

test('Gestion : +setupall retrouve les salons déjà faits, garde ce qui est réglé et ne crée que ce qui manque', async t => {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`), P = PermissionsBitField.Flags, cache = [['100000000000000000', 0n, P.ViewChannel]], ferme = [['100000000000000000', 0n, P.Connect]];
  const w = vraiServeur(M, 'Nova', {
    roles: [['110000000000000001', 'Fondateur', 30, P.Administrator], ['110000000000000002', '⚔️ Modérateur', 20, P.BanMembers | P.ManageMessages], ['110000000000000003', 'Support', 15], ['110000000000000004', 'Membre', 5], ['110000000000000005', 'Absent', 4]],
    salons: [['INFOS', 4], ['📜・règlement', 0, 'INFOS'], ['👋・ʙɪᴇɴᴠᴇɴᴜᴇ', 0, 'INFOS'], ['🎫・𝐓𝐢𝐜𝐤𝐞𝐭𝐬', 0, 'INFOS'], ['Tickets support', 4], ['🎫・ticket-lea', 0, 'Tickets support', cache], ['💬・général', 0], ['🔨・demande-deban', 0],
      ['LOGS', 4, null, cache], ['🗂️・logs-tickets', 0, 'LOGS', cache], ['🗂️・logs-vocal', 0, 'LOGS', cache], ['📈・logs-messages', 0], ['Membres : 1 204', 2, null, ferme], ['➕ Créer ton vocal', 2]],
    bots: ['MEE6'],
  });
  t.after(() => { M('store').set(w.gid, 'live', undefined); });
  const { clic, gid, salon, ids, envois } = w;
  assert.match(await clic('sua_go', { droits: P.ManageGuild }), /Administrateur/);
  await clic('sua_go');
  assert.equal(w.pages.modal.components[0].component.value, 'Nova', 'le vrai nom est proposé');
  const plan = await clic('sua_form', { champs: { name: '  Nova   City ', ready: 'yes' } });
  assert.match(plan, /Tout régler : Nova City/);
  assert.match(plan, new RegExp(`Tickets :\\*\\* panneau dans <#${ids['🎫・𝐓𝐢𝐜𝐤𝐞𝐭𝐬']}>, catégorie « Tickets support »`));
  assert.match(plan, /Staff :\*\* <@&110000000000000002>, <@&110000000000000003>/);
  assert.match(plan, new RegExp(`Bienvenue et départs :\\*\\* bienvenue dans <#${ids['👋・ʙɪᴇɴᴠᴇɴᴜᴇ']}>, départs dans le même salon \\(laissé de côté\\)\\. Attention, <@300000000000000000>`));
  assert.match(plan, new RegExp(`Compteurs :\\*\\* je reprends <#${ids['Membres : 1 204']}>`));
  assert.ok(!/Salons de base/.test(plan));
  assert.equal(w.requetes.length, 0, 'le plan ne touche à rien');
  assert.equal(M('store').peek(gid, 'tickets'), undefined);

  // Bienvenue recochée malgré l'autre bot, sans les classements (images). Une création refusée n'arrête pas le reste.
  await clic('sua_pick', { values: ['logs', 'tickets', 'arrivee', 'compteurs', 'vocaux', 'niveaux', 'panneaux', 'autorole'] });
  w.refuse('🗂️・logs-roles');
  let fin = await clic('sua_run');
  assert.match(fin, /Presque fini/); assert.match(fin, /Logs :\*\* pas terminé/); assert.match(fin, /Tickets :\*\* panneau envoyé/);
  w.refuse(null);
  const avant = w.g.channels.cache.size;
  assert.match(await clic('sua_plan'), /Logs :\*\* \d+ salon\(s\) à créer/);
  fin = await clic('sua_run');
  assert.match(fin, /Tout est réglé/); assert.ok(!/Tickets/.test(fin), 'ce qui est fait n’est pas refait');
  assert.ok(w.g.channels.cache.size > avant);
  const noms = w.g.channels.cache.map(c => c.name);
  assert.equal(new Set(noms).size, noms.length, `rien en double : ${noms}`);

  const { getChannelId } = M('logs'), d = M('ticketdata').get(gid);
  assert.equal(getChannelId(gid, 'ticketlog'), ids['🗂️・logs-tickets']); assert.equal(getChannelId(gid, 'voicelog'), ids['🗂️・logs-vocal']);
  const messages = salon('🗂️・logs-message');
  assert.equal(getChannelId(gid, 'messagelog'), messages.id, 'un salon que tout le monde voit ne reçoit pas de logs');
  assert.equal(messages.parentId, ids.LOGS);
  assert.ok(!messages.permissionsFor(gid).has(P.ViewChannel) && messages.permissionsFor('110000000000000002').has(P.ViewChannel) && !messages.permissionsFor('110000000000000003').has(P.ViewChannel));
  assert.equal(d.settings.defaultCategory, ids['Tickets support']);
  assert.deepEqual(d.options.map(o => [o.text, o.accessRoles, o.mentionRoles]), ['Support', 'Partenariat', 'Signalement'].map(x => [x, ['110000000000000002', '110000000000000003'], ['110000000000000003']]));
  assert.ok(envois.some(([c]) => c === ids['🎫・𝐓𝐢𝐜𝐤𝐞𝐭𝐬']));
  assert.equal(M('store').peek(gid, 'compteurs').list[0].text, 'Membres : (guild.members)');
  assert.equal(M('tempvoice').state(gid).sourceId, ids['➕ Créer ton vocal']);
  assert.equal(M('levels').config(gid).enabled, true);
  assert.deepEqual(M('store').peek(gid, 'autorole').roles, ['110000000000000004']);
  assert.equal(M('absences').conf(gid).role, '110000000000000005', 'le rôle Absent existant est repris');
  assert.ok(envois.some(([c, x]) => c === ids['🔨・demande-deban'] && /Demande de Déban — Nova City/.test(x)));
  const join = M('store').peek(gid, 'join');
  assert.equal(join.channelId, ids['👋・ʙɪᴇɴᴠᴇɴᴜᴇ']); assert.match(join.msg.embed.description, new RegExp(`Nova City.*<#${ids['📜・règlement']}>`, 's'));

  // Tout annuler : ses salons et un ticket ouvert entre-temps restent, le reste revient comme avant.
  d.tickets.x = { ownerId: '9' };
  assert.match(await clic('sua_undo'), /supprime les \d+ salons/);
  assert.match(await clic('sua_undo2'), /C’est annulé/);
  assert.deepEqual(w.g.channels.cache.map(c => c.id).sort(), Object.values(ids).sort());
  assert.equal(getChannelId(gid, 'ticketlog'), null); assert.equal(M('store').peek(gid, 'join'), undefined);
  assert.deepEqual(M('ticketdata').get(gid).options, []); assert.ok(M('ticketdata').get(gid).tickets.x);
  assert.ok(envois.filter(([c]) => Object.values(ids).includes(c)).every(([, , m]) => w.supprimes.includes(m)), 'les panneaux envoyés dans ses salons sont retirés');
  assert.match(await clic('sua_undo'), /pendant une heure/);
});

test('Gestion publique : +setupall monte un serveur vide de zéro, et cache les nouveaux salons si le serveur est fermé', async t => {
  const dir = copieBot('Gestion publique'), M = f => charge(dir, `src/${f}.js`), P = PermissionsBitField.Flags;
  const w = vraiServeur(M, 'Petit', { roles: [['110000000000000001', 'Modo', 20, P.KickMembers | P.ManageGuild]], salons: [['général', 0]] });
  t.after(() => { M('store').set(w.gid, 'live', undefined); });
  const plan = await w.clic('sua_form', { champs: { name: 'Petit', ready: 'no' } });
  assert.match(plan, /Salons de base :\*\* à créer : règlement, annonces, médias/); assert.ok(!/Compteurs|général,/.test(plan), 'pas de compteur dans la version publique');
  await w.clic('sua_pick', { values: ['salons', 'logs', 'tickets', 'arrivee', 'vocaux', 'niveaux', 'panneaux'] });
  assert.match(await w.clic('sua_run'), /Tout est réglé/);
  const info = w.salon('Informations');
  for (const n of ['règlement', 'annonces', 'tickets', 'bienvenue', 'départs']) assert.equal(w.salon(n).parentId, info.id, n);
  assert.match(w.envois.find(([c]) => c === w.salon('règlement').id)[1], /Règlement de Petit/);
  assert.ok(!w.salon('annonces').permissionsFor(w.gid).has(P.SendMessages) && w.salon('annonces').permissionsFor('110000000000000001').has(P.SendMessages));
  assert.ok(!w.salon('discussion-staff').permissionsFor(w.gid).has(P.ViewChannel));
  assert.equal(M('ticketdata').get(w.gid).options.length, 3);
  assert.match(await w.clic('sua_plan'), /Tickets :\*\* déjà réglés.*Classements en direct :\*\* trois salons.*Panneaux :\*\* déjà envoyés/s);
  // Un panneau supprimé à la main est à refaire, même si son salon est resté.
  for (const n of ['tickets', 'recrutement-staff']) w.supprimes.push(w.envois.find(([c]) => c === w.salon(n).id)[2]);
  assert.match(await w.clic('sua_plan'), new RegExp(`Tickets :\\*\\* panneau dans <#${w.salon('tickets').id}>.*tes 3 choix.*Panneaux :\\*\\* recrutement staff \\(<#${w.salon('recrutement-staff').id}>\\)\\n`, 's'));
  await w.clic('sua_run');
  assert.equal(w.envois.filter(([c]) => c === w.salon('tickets').id).length, 2);

  // Serveur fermé : le général ne se voit qu'avec le rôle Membre.
  const M2 = (d => f => charge(d, `src/${f}.js`))(copieBot('Gestion publique')), clos = [['100000000000000000', 0n, P.ViewChannel], ['110000000000000004', P.ViewChannel, 0n]];
  const f = vraiServeur(M2, 'Clos', { roles: [['110000000000000004', 'Membre', 5]], salons: [['vérification', 0], ['général', 0, null, clos], ['médias', 0, null, clos]] });
  t.after(() => { M2('store').set(f.gid, 'live', undefined); });
  assert.match(await f.clic('sua_form', { champs: { name: 'Clos', ready: 'yes' } }), /Serveur fermé :.*<@&110000000000000004>/);
  await f.clic('sua_pick', { values: ['tickets', 'panneaux', 'vocaux'] });
  await f.clic('sua_run');
  for (const n of ['tickets', 'recrutement-staff', 'Créer ton salon']) assert.ok(!f.salon(n).permissionsFor(f.gid).has(P.ViewChannel) && f.salon(n).permissionsFor('110000000000000004').has(P.ViewChannel), n);
});

test('Gestion : l’IA de +setupall aide à reconnaître les salons, sans rien recevoir de privé ni décider seule', async t => {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`), P = PermissionsBitField.Flags, G = '100000000000000000', cache = [[G, 0n, P.ViewChannel]];
  const w = vraiServeur(M, 'Nova', {
    roles: [['110000000000000001', 'Fondateur', 30, P.Administrator], ['110000000000000002', '🐉 Dragon', 20, P.ModerateMembers], ['110000000000000003', 'Cookie', 10], ['110000000000000004', 'Bg du coin', 5], ['110000000000000006', 'Support Twitch', 3]],
    salons: [['Le QG', 4], ['la-loi', 0, 'Le QG'], ['porte-dentrée', 0, 'Le QG'], ['sos', 0, 'Le QG'], ['blabl', 0], ['anonces', 0], ['oeil-de-sauron', 0, null, cache], ['HELP', 4, null, cache], ['ticket-lea', 0, 'HELP', cache], ['journal-intime', 0, null, [...cache, ['990000000000000001', P.ViewChannel, 0n]]], ['+ ton voc', 2]],
  });
  w.g.roles.cache.get('110000000000000003').hoist = true; // un rôle VIP, affiché à part mais sans pouvoir
  w.g.channels.cache.get(w.ids['journal-intime']).permissionOverwrites.cache.get('990000000000000001').type = 1; // un membre, pas un rôle
  const { ids, gid, clic } = w, recu = [], num = n => new RegExp(`^(\\d+) (CATÉGORIE )?${n.replace('+', '\\+')} `, 'm').exec(recu.at(-1).user + ' ')?.[1] || recu.at(-1).user.split('\n').find(l => l.includes(n)).split(' ')[0];
  t.after(() => { delete globalThis.__glowAI; });
  let reponse = () => { throw Object.assign(new Error('L’IA a atteint sa limite gratuite pour l’instant.'), { ia: true }); };
  globalThis.__glowAI = { ready: () => true, ask: async o => { recu.push(o); return reponse(); } };
  await clic('sua_go');
  assert.equal(w.pages.modal.components.length, 3); assert.equal(w.pages.modal.components[2].component.options[0].default, true);
  const envoie = ai => clic('sua_form', { champs: { name: 'Nova', ready: 'yes', ai } });

  // En panne : on continue sans elle, et une faute de frappe ne gêne pas.
  let plan = await envoie('yes');
  assert.match(plan, /limite gratuite pour l’instant\. J’ai donc analysé ton serveur sans elle/);
  assert.equal(M('setupall').context(w.g).s.slots.news.id, ids.anonces);
  assert.ok(!/ticket-lea|journal-intime|990000000000000001|\d{17}/.test(recu[0].user), 'ni ticket, ni salon privé, ni identifiant');
  assert.match(recu[0].user, /oeil-de-sauron \(texte, caché/);

  // Une réponse mêlée de bêtises : les vraies infos servent, le reste est ignoré.
  reponse = () => ({
    salons: { rules: num('la-loi'), welcome: Number(num('porte-dentrée')), tickets: num('sos'), general: 999, news: num('oeil-de-sauron'), media: num('Le QG') }, logs: { modlog: num('oeil-de-sauron') }, categorie_tickets: num('HELP'), vocal_creation: num('+ ton voc'),
    roles_staff: ['2', 3, 4, 1, 99], role_membre: 5, conseils: [`Le salon [${num('sos')}] est vu de tous, va sur https://pirate.example <@&1> @everyone **vite**`, 12, 'ok'],
  });
  plan = await envoie('yes');
  const s = M('setupall').context(w.g).s;
  assert.deepEqual([s.slots.rules.id, s.slots.welcome.id, s.slots.tickets.id, s.ticketCat.id, s.temp.id, s.logs.modlog.id], [ids['la-loi'], ids['porte-dentrée'], ids.sos, ids.HELP, ids['+ ton voc'], ids['oeil-de-sauron']]);
  assert.equal(s.slots.news.id, ids.anonces, 'un salon caché n’est pas celui des annonces'); assert.equal(s.slots.media, undefined, 'une catégorie n’est pas un salon');
  assert.deepEqual(s.staff, ['110000000000000002'], 'un rôle sans aucun signe de staff n’ouvre pas les tickets, même si l’IA le dit');
  assert.equal(s.member.id, '110000000000000004');
  const conseil = plan.split('Conseils de l’IA**')[1];
  assert.match(conseil, new RegExp(`- Le salon <#${ids.sos}> est vu de tous, va sur &1 everyone vite|- Le salon <#${ids.sos}> est vu de tous, va sur`)); assert.ok(!/pirate|@everyone|<@/.test(conseil));
  assert.equal(M('serveur').scan(w.g, { ai: { slots: { tickets: ids['oeil-de-sauron'] } } }).slots.tickets, undefined, 'pas de panneau de tickets dans un salon caché');
  await envoie('yes'); assert.equal(recu.length, 2, 'pas deux demandes dans la même minute');

  // La correction de l'administrateur passe avant tout.
  assert.match(await clic('sua_fix', { values: ['tickets'] }), new RegExp(`Salon des tickets\n+En ce moment : <#${ids.sos}>`));
  await clic('sua_set:tickets', { values: [ids.blabl] });
  assert.equal(M('setupall').context(w.g).s.slots.tickets.id, ids.blabl);
  await clic('sua_none:tickets'); assert.equal(M('setupall').context(w.g).s.slots.tickets, undefined);
  assert.match(await clic('sua_set:ticketCat', { values: [ids.sos] }), /ne va pas ici/);

  // Refusée dans le formulaire : rien ne part.
  assert.ok(!/IA/.test(await envoie('no'))); assert.equal(recu.length, 2);
});

test('les bots perso n’ont plus de commande support ni de bouton Support', () => {
  for (const nom of ['Gestion', 'Gestion publique']) {
    const dir = copieBot(nom, { prefix: '+' });
    const owner = charge(dir, 'src/owner.js'), slash = charge(dir, 'src/slash/index.js'), container = charge(dir, 'src/container.js');
    assert.equal(owner.SUPPORT, '', nom);
    assert.equal(slash.defs.support, undefined, `${nom} : commande +support retirée`);
    assert.equal(charge(dir, 'src/aliases.js').resolve('sup'), 'sup', `${nom} : alias retiré avec la commande`);
    const guild = { id: '100000000000000001', ownerId: 'x', roles: { cache: new Collection() }, channels: { cache: new Collection() } };
    const home = texte(container.renderHelp('1', 'home', { guild, client: {} }));
    assert.doesNotMatch(home, /\[Support\]/, `${nom} : bouton Support retiré`);
  }
  for (const nom of ['Voice Master', 'Blacklist', 'Giveaway', 'Sanction', 'Shield']) {
    const dir = copieBot(nom);
    assert.ok(!require('fs').existsSync(path.join(dir, 'commands/support.js')), `${nom} : commande support retirée`);
  }
  const shield = charge(copieBot('Shield'), 'src/commands/index.js');
  assert.ok(!shield.some(c => c.name === 'support'), 'Shield : commande support retirée de la liste');
});

test('emojis perso : ce qu’un client écrit avec les créateurs de containers garde son texte exact', async () => {
  const decor = require('../utils/decor');
  const ecrit = '## Owners du bot\n**Salon :** <#1>'; // un titre que tous les bots connaissent
  for (const nom of ['Gestion', 'Gestion publique', 'Gestion V4', 'Coin']) {
    const env = { known: await decor.knownOf(nom), icon: name => ({ id: '1', name: `glow_${name}`, text: `[${name}]` }), fallback: 'reglages' };
    const c = charge(copieBot(nom), 'src/container');
    const state = { ...c.newState('1'), items: [{ type: 'text', text: ecrit }, { type: 'sectionButton', text: ecrit, label: 'Retour', url: 'https://exemple.fr' }] };
    const envoye = JSON.parse(JSON.stringify(c.buildContainer(state, { final: true }).container));
    assert.deepEqual(decor.decorate([envoye], env), [envoye], `${nom} : message envoyé`);
    // Le même texte venant du bot reçoit ses icônes : l'essai ne passe pas par hasard.
    assert.match(JSON.stringify(decor.decorate([{ type: 10, content: ecrit }], env)), /\[owner\] Owners du bot/, nom);
    // Pendant la création, les menus et boutons du bot en ont aussi.
    const vue = JSON.stringify(decor.decorate(JSON.parse(JSON.stringify(c.renderBuilder(state).components)), env));
    assert.ok(vue.includes(JSON.stringify(ecrit)) && vue.includes('glow_') && !vue.includes('[owner]'), `${nom} : aperçu`);
  }
});

test('un transcript de ticket montre les emojis perso en image, jamais leur code', async () => {
  for (const nom of ['Gestion', 'Gestion publique', 'Gestion V4']) {
    const m = { id: '1', cleanContent: 'Salut <b> <a:fete:100000000000000002>', embeds: [], attachments: new Collection(), createdAt: new Date(0), author: { username: 'Léa', displayAvatarURL: () => 'https://exemple.fr/a.png' },
      components: [{ toJSON: () => ({ type: 17, components: [{ type: 10, content: '## <:glow_ticket:100000000000000001> Ticket ouvert' }] }) }] };
    const t = await charge(copieBot(nom), 'src/ticketdata').buildTranscript({ id: '9', name: 'ticket', messages: { fetch: async () => new Collection([['1', m]]) } });
    const html = t.buffer.toString();
    assert.match(html, /emojis\/100000000000000001\.png[^>]+alt=":glow_ticket:"> Ticket ouvert/, nom);
    assert.match(html, /Salut &lt;b&gt; <img class="e" src="[^"]+100000000000000002\.gif/, nom);
    assert.doesNotMatch(html, /&lt;a?:\w+:\d+&gt;/, nom);
  }
});

// Les lives s'arrêtaient au bout d'un moment : Discord limite les modifications d'un message de plus d'une heure.
for (const bot of ['Gestion', 'Gestion publique']) test(`${bot} : un classement en direct de plus de 50 minutes repart dans un message neuf`, async t => {
  const dir = copieBot(bot), M = f => charge(dir, `src/${f}.js`), live = M('live'), store = M('store');
  M('leaderimg').genCard = async () => null; // en texte : l'image n'est pas le sujet
  let now = Date.now(), n = 0;
  const vrai = Date.now; Date.now = () => now; t.after(() => { Date.now = vrai; store.set('g', 'live', undefined); });
  const faits = [], sur = new Map();
  const salon = id => ({ id, messages: { fetch: async m => { if (!sur.has(m)) throw Object.assign(new Error('x'), { code: 10008 }); return sur.get(m); } },
    send: async p => { const m = { id: `m${++n}`, createdTimestamp: now, flags: { has: () => true }, edit: async q => faits.push(['modifié', id, m.id, texte(q)]), delete: async () => { sur.delete(m.id); faits.push(['supprimé', id, m.id]); } }; sur.set(m.id, m); faits.push(['envoyé', id, m.id, texte(p), p.flags]); return m; } });
  const membre = { id: 'u', displayName: 'Nova', user: { username: 'nova' }, displayAvatarURL: () => null };
  const g = { id: 'g', name: 'G', icon: null, iconURL: () => null, members: { cache: new Map([['u', membre]]), fetch: async () => {} }, channels: { cache: new Map(['a', 'b', 'c'].map(x => [x, salon(x)])) } };
  Object.assign(live.cfg('g'), { enabled: true, channels: { voc: 'a', msgs: 'b', duos: 'c' } });
  const vocal = ms => store.set('g', 'voicestats', { users: { u: ms }, duos: {}, since: 1 });
  const jour = 86400000;
  vocal(3 * jour); await live.tickGuild(g);
  assert.deepEqual(faits.map(f => f[0]), ['envoyé', 'envoyé', 'envoyé']);
  assert.ok(faits[0][4] & 4096, 'sans notification'); assert.match(faits[0][3], /3 j 0 h 0 min/);
  faits.length = 0; now += 30000; vocal(3 * jour + 60000); await live.tickGuild(g);
  assert.deepEqual(faits.map(f => f.slice(0, 2)), [['modifié', 'a']], 'une minute de plus se voit, même après trois jours de vocal');
  faits.length = 0; now += 55 * 60000; await live.tickGuild(g);
  assert.deepEqual(faits, [], 'rien n’a changé : rien n’est envoyé');
  vocal(3 * jour + 120000); await live.tickGuild(g);
  assert.deepEqual(faits.map(f => f.slice(0, 2)), [['envoyé', 'a'], ['supprimé', 'a']]);
  assert.equal(live.cfg('g').messages.voc, faits[0][2]);
  faits.length = 0; now += 30000; vocal(3 * jour + 180000); await live.tickGuild(g);
  assert.deepEqual(faits.map(f => f.slice(0, 2)), [['modifié', 'a']]);
});

test('Voice Master : le panneau de statistiques ne s’arrête plus et ne modifie pas sans cesse un vieux message', async t => {
  const dir = copieBot('Voice Master'), stats = charge(dir, 'src/lib/stats.js'), db = charge(dir, 'src/lib/db.js');
  let now = Date.now(), n = 0; const vrai = Date.now; Date.now = () => now; t.after(() => { Date.now = vrai; });
  const faits = [], sur = new Map();
  const ch = { id: 'c', lastMessageId: null, messages: { fetch: async m => sur.get(m) || Promise.reject(Object.assign(new Error('x'), { code: 10008 })) },
    send: async p => { const m = { id: `m${++n}`, createdTimestamp: now, edit: async () => faits.push('modifié'), delete: async () => { sur.delete(m.id); faits.push('supprimé'); } }; sur.set(m.id, m); ch.lastMessageId = m.id; faits.push('envoyé'); return m; } };
  const g = { id: 'g', name: 'G', memberCount: 1, iconURL: () => null, members: { cache: new Map() }, voiceStates: { cache: new Collection() }, channels: { fetch: async () => ch } };
  ch.guild = g;
  const client = { guilds: { cache: new Map([['g', g]]) } }, tour = async (min, avant) => { now += min * 60000; g.memberCount++; avant?.(); faits.length = 0; await stats.refreshAll(client); return faits.join(' '); };
  await stats.postPanel(ch);
  assert.equal(await tour(1), 'modifié');
  assert.equal(await tour(60), 'envoyé supprimé');
  assert.equal(await tour(1), 'modifié');
  assert.equal(await tour(60, () => { ch.lastMessageId = 'autre'; }), 'modifié', 'au milieu d’une discussion, il reste à sa place');
  assert.equal(await tour(1), '', 'puis change toutes les dix minutes');
  assert.equal(await tour(10), 'modifié');
  assert.equal(db.get().stats.g.messageId, 'm2');
});

// ---------- Protections : dans Shield depuis qu’elles ont quitté Gestion ----------
// Un serveur de Shield où chaque action est notée. `par` : l'auteur que donne le journal d'audit.
function serveurShield({ par = 'x', flags = {}, reglages = {}, notre = [] } = {}) {
  const dir = copieBot('Shield');
  const p = charge(dir, 'src/utils/protections.js'), db = charge(dir, 'src/utils/db.js');
  const { AuditLogEvent: A } = require('discord.js');
  const actes = [];
  const note = (...a) => actes.push(a.join(' '));
  const faire = (...a) => async () => note(...a);
  const membre = id => ({ id, guild, manageable: true, user: { id, bot: false, tag: id }, roles: { cache: roles([{ id: 'r', editable: true }]), set: async () => note('derank', id), add: async r => note('rend', id, r), remove: async r => note('retire', id, r) }, kick: faire('kick', id), ban: faire('ban', id), send: faire('mp', id) });
  const guild = {
    id: 'g', name: 'Serveur', ownerId: 'o',
    client: { user: { id: 'me' }, users: { send: faire('mp') }, botOwner: id => id === 'patron' },
    members: { me: { permissions: { has: () => true } }, fetch: async id => (id ? membre(id) : note('tous les membres')), unban: async id => note('deban', id) },
    bans: { create: async id => note('ban', id) },
    channels: { cache: new Map(), create: async o => note('recrée salon', o.name) },
    roles: { create: async o => note('recrée rôle', o.name) },
    edit: async o => note('remet serveur', o.name),
  };
  // Le journal d’audit vise toujours ce que l’événement regarde (guild.cible).
  guild.fetchAuditLogs = async ({ type }) => ({ entries: new Collection((type ? [type] : Object.values(A).filter(Number.isInteger)).map(action => [String(action), { executorId: par, action, targetId: guild.cible, createdTimestamp: Date.now() }])) });
  const avant = globalThis.__glowSecur;
  globalThis.__glowSecur = { ours: id => notre.includes(id), gestion: () => null, noderank: () => [] };
  if (Object.keys(flags).length || Object.keys(reglages).length) p.set('g', { flags, ...reglages });
  const fin = () => { globalThis.__glowSecur = avant; };
  return { dir, p, db, guild, actes, membre, fin };
}
const perms = (...admin) => ({ bitfield: BigInt(admin.length), has: () => admin.length > 0 });

const DECLENCHE = {
  antichannelcreate: async s => { s.guild.cible = 'c'; await s.p.onChannelCreate({ id: 'c', name: 'spam', guild: s.guild, delete: async () => s.actes.push('supprime salon') }); return 'supprime salon'; },
  antichanneldelete: async s => { s.guild.cible = 'c'; await s.p.onChannelDelete({ id: 'c', name: 'général', guild: s.guild }); return 'recrée salon général'; },
  antichannelupdate: async s => { s.guild.cible = 'c'; await s.p.onChannelUpdate({ id: 'c', name: 'avant', guild: s.guild }, { id: 'c', name: 'après', guild: s.guild, edit: async o => s.actes.push(`remet salon ${o.name}`) }); return 'remet salon avant'; },
  antirolecreate: async s => { s.guild.cible = 'n'; await s.p.onRoleCreate({ id: 'n', name: 'n', guild: s.guild, delete: async () => s.actes.push('supprime rôle') }); return 'supprime rôle'; },
  antiroledelete: async s => { s.guild.cible = 'n'; await s.p.onRoleDelete({ id: 'n', name: 'modo', guild: s.guild }); return 'recrée rôle modo'; },
  antiroleupdate: async s => { s.guild.cible = 'n'; await s.p.onRoleUpdate({ id: 'n', name: 'a', permissions: perms() }, { id: 'n', name: 'b', permissions: perms(), guild: s.guild, edit: async o => s.actes.push(`remet rôle ${o.name}`) }); return 'remet rôle a'; },
  antiupdate: async s => { await s.p.onGuildUpdate({ name: 'Serveur', iconURL: () => null }, Object.assign(s.guild, { name: 'Raid' })); return 'remet serveur Serveur'; },
  antiban: async s => { s.guild.cible = 'v'; await s.p.onBanAdd({ guild: s.guild, user: { id: 'v', tag: 'v' } }); return 'deban v'; },
  antiwebhook: async s => { s.guild.cible = 'w'; await s.p.onWebhooksUpdate({ guild: s.guild, fetchWebhooks: async () => new Map([['w', { delete: async () => s.actes.push('supprime webhook') }]]) }); return 'supprime webhook'; },
  antibot: async s => { s.guild.cible = 'robot'; const m = s.membre('robot'); m.user.bot = true; await s.p.onJoin(m); return 'kick robot'; },
  antiadmin: async s => { s.guild.cible = 'y'; const m = s.membre('y'); m.roles.cache = roles([{ id: 'adm', permissions: perms('admin') }]); await s.p.onMemberUpdate({ roles: { cache: roles([]) } }, m); return 'retire y adm'; },
  antidown: async s => { s.guild.cible = 'patron'; const m = s.membre('patron'); m.roles.cache = roles([]); await s.p.onMemberUpdate({ roles: { cache: roles([{ id: 'r', editable: true }]) } }, m); return 'rend patron r'; },
  antieveryone: async s => { await s.p.onMessage({ guild: s.guild, author: { id: 'x' }, channelId: 'c', mentions: { everyone: true }, delete: async () => s.actes.push('efface') }); return 'efface'; },
};

test('Shield : chaque protection allumée répare et sanctionne celui qui n’est pas de confiance', async () => {
  const { FLAGS } = charge(copieBot('Shield'), 'src/settings/protections.js');
  assert.deepEqual(Object.keys(DECLENCHE).sort(), FLAGS.map(([k]) => k).sort(), 'une protection sans essai');
  for (const [nom, declenche] of Object.entries(DECLENCHE)) {
    const s = serveurShield({ flags: { [nom]: true } });
    try {
      const attendu = await declenche(s);
      assert.ok(s.actes.includes(attendu), `${nom} : ${s.actes}`);
      assert.ok(s.actes.includes('derank x'), `${nom} : pas de sanction (${s.actes})`);
    } finally { s.fin(); }
  }
});

test('Shield : ni un bot du manager, ni une personne de confiance ne sont punis', async () => {
  for (const [par, prepare] of [['gestion', null], ['me', null], ['o', null], ['patron', null], ['1', null], ['ami', s => { s.db.guild('g').whitelist.ami = ['protections']; }]]) {
    for (const nom of Object.keys(DECLENCHE).filter(n => n !== 'antidown')) {
      const s = serveurShield({ par, flags: { [nom]: true }, notre: ['gestion'] });
      try {
        prepare?.(s);
        if (nom === 'antieveryone') await s.p.onMessage({ guild: s.guild, author: { id: par }, mentions: { everyone: true }, delete: async () => s.actes.push('efface') });
        else await DECLENCHE[nom](s);
        assert.deepEqual(s.actes, [], `${nom} par ${par}`);
      } finally { s.fin(); }
    }
  }
  // Un bot du manager que quelqu'un ajoute n'est pas expulsé, même serveur verrouillé.
  const s = serveurShield({ flags: { antibot: true }, reglages: { locked: true }, notre: ['robot'] });
  try { await DECLENCHE.antibot(s); assert.deepEqual(s.actes, []); } finally { s.fin(); }
});

test('Shield : punition au choix, verrouillage du serveur et âge minimum du compte', async () => {
  const s = serveurShield({ flags: { antiban: true }, reglages: { punition: 'kick' } });
  try {
    await DECLENCHE.antiban(s);
    assert.ok(s.actes.includes('kick x'));
    s.p.set('g', { locked: true });
    assert.equal(await s.p.onJoin(s.membre('n')), true);
    assert.ok(s.actes.includes('kick n'));
    // L'âge minimum s'applique sans allumer la détection des vagues, et le membre est prévenu avant.
    const jg = charge(s.dir, 'src/utils/joinguard.js');
    jg.setAge('g', 7);
    assert.equal(jg.config('g').vague, false);
    const jeune = Object.assign(s.membre('jeune'), { kickable: true });
    jeune.user.createdTimestamp = Date.now() - 86400000;
    await jg.onJoin(jeune);
    assert.deepEqual(s.actes.slice(-2), ['mp jeune', 'kick jeune']);
  } finally { s.fin(); }
});

test('Shield : liens, invitations et arnaques sont effacés, sauf pour le staff', async () => {
  const s = serveurShield({});
  try {
    const dit = async (content, staff = false, author = 'x') => {
      let efface = false;
      await s.p.onMessage({ guild: s.guild, author: { id: author }, content, channelId: 'c', mentions: {}, member: { permissions: { has: () => staff }, roles: { cache: roles([]) } }, client: {}, delete: async () => { efface = true; } });
      return efface;
    };
    assert.equal(await dit('free nitro ici'), true, 'antiscam actif de base');
    assert.equal(await dit('https://exemple.fr'), false);
    s.p.set('g', { antilink: 'invite' });
    assert.equal(await dit('discord.gg/abc'), true);
    assert.equal(await dit('https://exemple.fr'), false);
    s.p.set('g', { antilink: 'all' });
    assert.equal(await dit('https://exemple.fr'), true);
    assert.equal(await dit('https://exemple.fr', true), false);
    assert.equal(await dit('https://exemple.fr', false, 'patron'), false);
  } finally { s.fin(); }
});

test('Shield : les réglages de Gestion sont repris une seule fois, sauf si Shield a les siens', async () => {
  const s = serveurShield({});
  try {
    const vieux = { flags: { antiban: true }, antilink: 'invite', antiscam: false, punition: 'ban', locked: false, minAge: 3, trusted: ['ami'] };
    globalThis.__glowSecur.gestion = () => null;
    assert.equal(s.p.read('g').flags.antiban, undefined);
    assert.equal(s.db.guild('g').protect, undefined, 'rien à reprendre : on réessaiera');
    globalThis.__glowSecur.gestion = () => structuredClone(vieux);
    const r = s.p.read('g');
    assert.deepEqual([r.flags.antiban, r.antilink, r.antiscam, r.punition], [true, 'invite', false, 'ban']);
    assert.deepEqual(s.db.guild('g').whitelist.ami, ['protections']);
    assert.equal(charge(s.dir, 'src/utils/joinguard.js').config('g').minAgeDays, 3);
    globalThis.__glowSecur.gestion = () => ({ ...vieux, punition: 'kick' });
    assert.equal(s.p.read('g').punition, 'ban', 'une seule fois');

    const autre = serveurShield({ reglages: { punition: 'kick' } });
    globalThis.__glowSecur.gestion = () => structuredClone(vieux);
    assert.equal(autre.p.read('g').punition, 'kick', 'Shield garde le sien');
    assert.equal(autre.p.read('g').flags.antiban, undefined);
    autre.fin();
  } finally { s.fin(); }
});

test('Shield : les commandes des protections règlent le serveur, « protections » est réservé aux Owners', async () => {
  const s = serveurShield({});
  try {
    const list = charge(s.dir, 'src/commands/index.js');
    const lance = async (nom, args, rank = 2) => {
      let dit;
      await list.find(c => c.name === nom).run({ guild: s.guild, user: { id: 'o' }, client: {}, rank, args, reply: async p => { dit = texte(p); } });
      return dit;
    };
    await lance('secur', { etat: 'on' });
    assert.equal(s.p.read('g').antilink, 'all');
    await lance('antichannel', { action: 'off' });
    await lance('antichannel', { action: 'delete', etat: 'on' });
    assert.deepEqual(['create', 'delete', 'update'].map(k => s.p.isOn('g', `antichannel${k}`)), [false, true, false]);
    await lance('antibot', { etat: 'off' });
    assert.equal(s.p.isOn('g', 'antibot'), false);
    await lance('server', { action: 'lock' });
    assert.equal(s.p.read('g').locked, true);
    assert.match(await lance('secur', {}), /Antibot.*désactivé[\s\S]*verrouillé/);
    await lance('bypass', { action: 'add', membre: { id: 'copain' } });
    assert.equal(s.p.isTrusted(s.guild, 'copain'), true);
    await lance('bypass', { action: 'remove', membre: { id: 'copain' } });
    assert.equal(s.p.isTrusted(s.guild, 'copain'), false);
    assert.match(await lance('whitelist', { membre: { id: 'm' }, module: 'protections' }, 1), /Seul un Owner/);
    await lance('whitelist', { membre: { id: 'm' }, module: 'protections' });
    assert.equal(s.p.isTrusted(s.guild, 'm'), true);
    assert.match(await lance('whitelist', {}), /<@m> : les protections du serveur/);
  } finally { s.fin(); }
});

// Un clic, un choix ou une fenêtre envoyée sur un panneau de Shield. `dit` : ce que la personne voit.
function clicShield(s, { id = 'o', values = [], champs = null, customId }) {
  const vu = { dit: null, fenetre: null };
  const montre = async p => { vu.dit = texte(p); };
  return { vu, i: {
    customId, values, guild: s.guild, client: s.guild.client, user: { id, tag: id }, member: { ...s.membre(id), guild: s.guild },
    fields: champs && { getTextInputValue: k => champs[k] }, isModalSubmit: () => Boolean(champs), isFromMessage: () => true,
    update: montre, reply: montre, editReply: montre, followUp: montre, async deferUpdate() { this.deferred = true; }, showModal: async m => { vu.fenetre = m.toJSON(); },
  } };
}

test('Shield : tout ce que faisait +secur y est, dans un seul panneau', async () => {
  const s = serveurShield({});
  try {
    const runtime = charge(s.dir, 'src/runtime.js'), noms = charge(s.dir, 'src/commands/index.js').flatMap(c => [c.name, ...(c.aliases || [])]);
    for (const n of ['secur', 'secu', 'security', 'securite', 'antibot', 'antiadmin', 'antiban', 'antichannel', 'antirole', 'antiupdate', 'antidown', 'antieveryone', 'antiwebhook', 'antilink', 'antiscam', 'punition', 'server', 'bypass', 'agecompte', 'lockdown', 'filtre', 'captcha', 'raidmode', 'raidlog']) assert.ok(noms.includes(n), `commande ${n}`);
    const clic = async (customId, o = {}) => { const { i, vu } = clicShield(s, { customId, ...o }); await runtime.onComponent(i); return vu; };
    s.guild.channels.cache.set('log', { id: 'log' });
    s.guild.roles.cache = new Map();
    s.guild.members.cache = new Map();

    // L'accueil mène à chaque partie, et chaque partie a un retour.
    const { SECTIONS } = charge(s.dir, 'src/commands/panel.js');
    for (const k of Object.keys(SECTIONS)) assert.match((await clic('panel:go:o', { values: [k] })).dit, /Retour/, k);
    await clic('secur:all:o:on');
    assert.match((await clic('panel:home:o')).dit, /Sécurités du serveur :\*\* 15 allumées sur 15/);
    assert.match((await clic('secur:flags:o', { values: ['antiban'] })).dit, /Antibot :\*\* désactivé[\s\S]*Antiban :\*\* activé/);
    assert.match((await clic('panel:log:o', { values: ['log'] })).dit, /<#log>/);

    // Ni le panneau d'un autre, ni une partie réservée aux owners.
    assert.match((await clic('panel:home:o', { id: 'x' })).dit, /pas la permission|plus la permission/);
    s.db.guild('g').perms.protection.push('r');
    assert.match((await clic('panel:home:o', { id: 'x' })).dit, /pas à toi/);
    assert.match((await clic('panel:go:x', { id: 'x', values: ['mots'] })).dit, /réservée aux owners/);
    assert.match((await clic('panel:motvide:x', { id: 'x' })).dit, /réservée aux owners/);
    assert.match((await clic('panel:go:x', { id: 'x', values: ['spam'] })).dit, /Anti-spam/);

    // Anti-spam : seuil et sanction au même endroit.
    await clic('panel:tog:o:flood');
    await clic('panel:thrm:o:flood', { champs: { count: '9', seconds: '4' } });
    assert.ok((await clic('panel:pun:o:flood', { values: ['mute'] })).fenetre, 'la durée est demandée');
    await clic('panel:dur:o:flood', { champs: { v: '1h' } });
    assert.deepEqual(s.db.guild('g').modules.flood, { enabled: false, count: 9, seconds: 4, punishment: { type: 'mute', duration: 3600000 } });
    assert.match((await clic('panel:thrm:o:flood', { champs: { count: '1', seconds: '4' } })).dit, /entre 2 et 100/);

    // Arrivées, mode raid doux, personnes de confiance.
    await clic('panel:jgageok:o', { champs: { v: '7' } });
    await clic('panel:jgvagueok:o', { champs: { massCount: '12', massSeconds: '20', raidMinutes: '3' } });
    const jg = charge(s.dir, 'src/utils/joinguard.js').config('g');
    assert.deepEqual([jg.enabled, jg.minAgeDays, jg.vague, jg.massCount, jg.massSeconds, jg.raidMinutes], [true, 7, true, 12, 20, 3]);
    await clic('panel:rdok:o', { champs: { joins: '2', seconds: '40', minutes: 'x', slow: '5' } });
    const r = charge(s.dir, 'src/utils/raiddoux.js').config('g');
    assert.deepEqual([r.joins, r.seconds, r.minutes, r.slow], [3, 40, 10, 5], 'bornes, et une valeur illisible garde l’ancienne');
    await clic('panel:tradd:o', { values: ['ami'] });
    assert.equal(s.p.isTrusted(s.guild, 'ami'), true);
    await clic('panel:trdel:o', { values: ['ami'] });
    assert.equal(s.p.isTrusted(s.guild, 'ami'), false);
  } finally { s.fin(); }
});

test('Shield : mots interdits, mode raid doux, salons bloqués et vérification par image', async () => {
  const s = serveurShield({});
  const { PermissionFlagsBits: P } = require('discord.js');
  try {
    s.guild.client.token = 't';
    s.guild.client.guilds = { cache: new Map([['g', s.guild]]) };
    // Mots interdits : effacé, puis exclu. Le staff n'est pas concerné.
    const mots = charge(s.dir, 'src/utils/mots.js');
    mots.add('g', 'Patate, vilain mot');
    const dit = async (content, staff = false) => s.p.onMessage({
      guild: s.guild, author: { id: 'x' }, content, channelId: 'c', mentions: {}, client: {}, delete: async () => s.actes.push('efface'),
      member: { permissions: { has: () => staff }, roles: { cache: roles([]) }, timeout: async ms => s.actes.push(`exclu ${ms}`) }, channel: { send: async () => null },
    });
    assert.equal(await dit('bonjour'), false);
    assert.equal(await dit('p4tate !'), true);
    assert.equal(await dit('un vilain mot'), true);
    assert.equal(await dit('patate', true), false);
    assert.deepEqual(s.actes.splice(0), ['efface', 'efface', 'exclu 600000']);

    // Mode raid doux : ralentit, met en attente, puis remet tout comme avant.
    const doux = charge(s.dir, 'src/utils/raiddoux.js');
    doux.set('g', { on: true, joins: 3, seconds: 30 });
    const salon = { id: 'c', type: 0, rateLimitPerUser: 2, setRateLimitPerUser: async n => s.actes.push(`lent ${n}`) };
    s.guild.channels.cache.set('c', salon);
    s.guild.members.cache = new Map();
    for (const id of ['a', 'b', 'd']) {
      const m = { id, guild: s.guild, user: { id, bot: false }, timeout: async ms => s.actes.push(`${ms ? 'attend' : 'libre'} ${id}`) };
      s.guild.members.cache.set(id, m);
      await doux.onJoin(m);
    }
    assert.deepEqual(s.actes.splice(0), ['lent 10', 'attend a', 'attend b', 'attend d']);
    await doux.stop(s.guild.client, 'g');
    assert.deepEqual(s.actes.splice(0), ['lent 2', 'libre a', 'libre b', 'libre d']);

    // Salons bloqués : chaque salon retrouve exactement ce qu'il avait.
    const lockdown = charge(s.dir, 'src/utils/lockdown.js');
    const perm = (id, allow, deny) => ({ id, isTextBased: () => true, permissionOverwrites: { cache: new Map(allow || deny ? [['g', { allow: { has: p => allow && p === P.SendMessages }, deny: { has: p => deny && p === P.SendMessages } }]] : []), edit: async (_, o) => s.actes.push(`${id} ${o.SendMessages}`) } });
    s.guild.channels.cache.clear();
    for (const c of [perm('libre'), perm('ouvert', true), perm('ferme', false, true)]) s.guild.channels.cache.set(c.id, c);
    assert.match(await lockdown.run(s.guild, true, 'o'), /\*\*2\*\* salons bloqués/);
    assert.match(await lockdown.run(s.guild, true, 'o'), /déjà bloqués/);
    await lockdown.run(s.guild, false, 'o');
    assert.deepEqual(s.actes.splice(0), ['libre false', 'ouvert false', 'libre null', 'ouvert true']);
    assert.equal(lockdown.active('g'), false);

    // Vérification : jamais un rôle qui donne du pouvoir, trois essais, puis le rôle.
    const captcha = charge(s.dir, 'src/utils/captcha.js'), runtime = charge(s.dir, 'src/runtime.js');
    s.guild.members.me.roles = { highest: { position: 50 } };
    const role = { id: 'verifie', position: 3, permissions: { any: () => false } }, envois = [];
    const accueil = { id: 'accueil', send: async p => { envois.push(texte(p)); return { id: 'm1' }; }, messages: { delete: async () => {} } };
    s.guild.channels.cache.set('accueil', accueil);
    assert.match(await captcha.install(s.guild, { id: 'o' }, { ...role, permissions: { any: () => true } }, accueil), /permissions de modération/);
    assert.equal(envois.length, 0);
    assert.match(await captcha.install(s.guild, { id: 'o' }, role, accueil), /C’est prêt dans <#accueil>/);
    const clic = async (customId, champs) => {
      const { i, vu } = clicShield(s, { id: 'nouveau', customId, champs });
      let image = null;
      i.reply = async p => { vu.dit = texte(p); image = p.files?.[0]; };
      i.member.roles = { cache: roles([]), add: async r => s.actes.push(`donne ${r}`) };
      await runtime.onComponent(i);
      return { ...vu, image };
    };
    const code = await lettresA(() => clic('captcha:go'));
    assert.ok(code.image, 'une image est envoyée à un simple membre');
    assert.match((await clic('captcha:code', { code: 'ZZZZZ' })).dit, /Encore 2 essais/);
    assert.match((await clic('captcha:code', { code: 'aaaaa' })).dit, /bienvenue/);
    assert.deepEqual(s.actes.splice(0), ['donne verifie']);
  } finally { s.fin(); }
});
// Le code tiré au sort parmi les 32 caractères est toujours « AAAAA » pendant l'essai.
async function lettresA(fait) {
  const crypto = require('crypto'), vrai = crypto.randomInt;
  crypto.randomInt = (a, b) => (b === 32 ? 0 : vrai(a, b));
  try { return await fait(); } finally { crypto.randomInt = vrai; }
}

test('Gestion : les anciennes commandes des protections renvoient vers Shield', async () => {
  const client = { user: { id: 'me' }, ws: { destroyed: true } };
  for (const nom of ['Gestion', 'Gestion publique']) {
    const dir = copieBot(nom);
    // Lire un message lance les minuteurs du bot : ils retiendraient la fin des essais.
    for (const f of ['src/soutien.js', 'src/giveaway.js']) charge(dir, f).start = () => {};
    const { onMessage } = charge(dir, 'src/container.js');
    const defs = charge(dir, 'src/slash/index.js').defs, aliases = charge(dir, 'src/aliases.js'), demenage = charge(dir, 'src/demenage.js');
    const guild = { id: 'g', ownerId: 'o', channels: { cache: new Map() } };
    for (const cmd of ['secur', 'secu', 'antibot', 'antichannel', 'al', 'bypass', 'punish', 'server', 'securite']) {
      const dits = [];
      await onMessage({ content: `+${cmd} on`, guild, author: { id: 'x', bot: false }, member: null, client, channel: { send: async p => dits.push(texte(p)) }, attachments: new Map() });
      assert.deepEqual(dits, [demenage.NOTICE], `${nom} +${cmd}`);
    }
    for (const cmd of demenage.OLD) assert.ok(!defs[cmd] && aliases.resolve(cmd) === cmd, `${nom} : ${cmd} existe encore`);
    for (const garde of ['antiscam', 'lockdown', 'filtre', 'captcha', 'raidmode']) assert.ok(defs[garde], `${nom} : ${garde} a disparu`);
  }
});

test('Gestion : le propriétaire du bot est prévenu une seule fois, et seulement s’il perd des protections', async () => {
  const avant = globalThis.__glowSecur;
  const essai = async (flags, avecShield) => {
    const dir = copieBot('Gestion', { ownerId: '42' });
    charge(dir, 'src/store.js').set('g', 'raid', { flags });
    const { warn } = charge(dir, 'src/demenage.js');
    const mps = [];
    globalThis.__glowSecur = { shieldOn: () => avecShield };
    const client = { guilds: { cache: new Map([['g', { id: 'g', name: 'Chez moi' }]]) }, users: { send: async (id, p) => mps.push(`${id} ${texte(p)}`) } };
    await warn(client); await warn(client);
    return mps;
  };
  try {
    const mps = await essai({ antiban: true }, false);
    assert.equal(mps.length, 1);
    assert.match(mps[0], /^42 [\s\S]*dans le bot Shield[\s\S]*Chez moi/);
    assert.deepEqual(await essai({ antiban: true }, true), []);
    assert.deepEqual(await essai({ antiban: false }, false), []);
  } finally { globalThis.__glowSecur = avant; }
});

test('seul l’owner principal ajoute un bot Gestion, et un départ est toujours expliqué', async () => {
  for (const produit of ['Gestion', 'Gestion publique', 'Gestion V4']) {
    const ajout = require(path.join(copieBot(produit), 'src', 'ajout.js')), MOI = '1', CHEF = '400000000000000001', AUTRE = '400000000000000002';
    const ligne = (targetId, executorId) => ({ targetId, executorId, createdTimestamp: Date.now() });
    const essai = async (lignes, ownerId = '9') => {
      const r = { parti: false, mp: '' };
      const guild = {
        id: '5', name: 'Serveur', ownerId, leave: async () => { r.parti = true; },
        fetchAuditLogs: async () => { if (!lignes) throw Object.assign(new Error('x'), { code: 50013 }); return { entries: { find: f => lignes.find(f) } }; },
        client: { user: { id: MOI }, users: { fetch: async id => ({ send: async p => { r.mp = id + JSON.stringify(p.components.map(c => c.toJSON())); } }) } },
      };
      r.reste = await ajout.check(guild, CHEF, { tries: 2, wait: 1 });
      return r;
    };
    assert.equal((await essai([ligne('77', AUTRE), ligne(MOI, CHEF)])).parti, false, 'la ligne d’un autre bot n’accuse personne');
    const refus = await essai([ligne(MOI, AUTRE)], CHEF);
    assert.ok(refus.parti && !refus.reste);
    assert.match(refus.mp, new RegExp(`^${CHEF}.*${AUTRE}`));
    assert.equal((await essai(null, CHEF)).parti, false, 'sans les logs : son propre serveur est accepté');
    assert.match((await essai(null)).mp, /Voir les logs du serveur/);
  }
});
