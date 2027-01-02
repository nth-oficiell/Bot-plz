// Les giveaways : tirage, conditions, salon supprimé, panneau et anciens fichiers.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Collection } = require('discord.js');
const { copieBot, texte } = require('./outils');

const charge = (dir, f) => require(path.join(dir, f));
const G = '800000000000000009';

// Faux serveur : un salon, un message, des membres qui reçoivent des messages privés.
function scene(ids = ['1', '2', '3', 'h']) {
  const s = { sent: [], edits: [], mp: [], gens: {} };
  s.msg = { id: 'm1', edit: async p => s.edits.push(texte(p)), delete: async () => {}, react: async () => {} };
  s.ch = { id: 'c', isTextBased: () => true, send: async p => { s.sent.push(p); return s.sent.length === 1 ? s.msg : { id: `m${s.sent.length}` }; }, messages: { fetch: async () => s.msg } };
  for (const id of ids) s.gens[id] = { id, user: { createdTimestamp: 0 }, joinedTimestamp: 0, roles: { cache: new Map() }, voice: {}, send: async p => s.mp.push([id, texte(p)]) };
  s.guild = { id: G, name: 'Serveur', channels: { cache: new Map([['c', s.ch]]) }, roles: { cache: new Map() }, emojis: { cache: new Map() }, members: { fetch: async id => s.gens[id] } };
  s.client = { ws: { destroyed: true }, guilds: { cache: new Map([[G, s.guild]]) } };
  s.guild.client = s.client;
  return s;
}
const lance = (g, s, opts = {}) => g.create(s.client, s.guild, { id: 'h' }, { channel: s.ch, mode: 'button', prize: 'Nitro', winnersCount: 1, durationMs: 60000, ...opts });
const moteur = bot => { const dir = copieBot(bot); return { dir, g: charge(dir, 'src/giveaway.js') }; };
const creer = (g, s, opts) => g.create({ guildId: G, user: { id: 'h' }, client: s.client, guild: s.guild }, { channel: s.ch, prize: 'Nitro', winnersCount: 1, durationMs: 60000, ...opts });

for (const bot of ['Gestion', 'Gestion publique', 'Gestion V4']) {
  test(`${bot} : le gagnant reçoit un MP, un salon ou un message supprimé clôt le giveaway et se dit`, async () => {
    const { g } = moteur(bot);
    const s = scene();
    const gw = await creer(g, s);
    gw.participants = ['1'];
    assert.equal(await g.endGiveaway(s.client, gw), true);
    assert.match(s.mp.find(m => m[0] === '1')[1], /Tu remportes \*\*Nitro\*\*/);
    assert.equal(await g.endGiveaway(s.client, gw), false, 'pas terminé deux fois');

    const a = scene();
    const perdu = await creer(g, a);
    perdu.participants = ['1'];
    a.guild.channels = { cache: new Map(), fetch: async () => { throw Object.assign(new Error('Unknown Channel'), { code: 10003 }); } };
    await g.endGiveaway(a.client, perdu);
    assert.ok(perdu.ended && perdu.gone === 'salon');
    assert.deepEqual(a.mp.map(m => m[0]).sort(), ['1', 'h'], 'le gagnant et l’organisateur sont prévenus');

    const b = scene();
    const sans = await creer(g, b);
    b.ch.messages.fetch = async () => { throw Object.assign(new Error('Unknown Message'), { code: 10008 }); };
    await g.endGiveaway(b.client, sans);
    assert.equal(sans.gone, 'message');
    assert.match(texte(b.sent.at(-1)), /message du giveaway a été supprimé/);
  });
}

test('un tirage qui tombe sur une panne passagère réessaie plus tard', async () => {
  const { g } = moteur('Gestion');
  const s = scene();
  const gw = await creer(g, s);
  s.ch.messages.fetch = async () => { throw Object.assign(new Error('coupure'), { code: 'ECONNRESET' }); };
  await assert.rejects(g.endGiveaway(s.client, gw));
  assert.equal(gw.ended, false);
});

test('Giveaway : tirage sans doublon, sans bot ni parti, et un reroll ne reprend pas les anciens gagnants', async () => {
  const { g } = moteur('Giveaway');
  const s = scene();
  s.gens.robot = { ...s.gens['1'], id: 'robot', user: { bot: true } };
  const gw = await lance(g, s, { winnersCount: 5 });
  gw.participants = ['1', '1', '2', 'robot', 'parti'];
  await g.endGiveaway(s.client, gw);
  assert.deepEqual([...gw.winners].sort(), ['1', '2']);
  gw.participants.push('3');
  assert.deepEqual(await g.reroll(s.client, gw, 1), ['3']);
  assert.deepEqual(await g.reroll(s.client, gw, 1), [], 'plus personne de nouveau');
  assert.deepEqual(gw.winners, ['3']);
  await assert.rejects(g.endGiveaway(s.client, gw), /déjà terminé/);
});

test('Giveaway : deux « Refaire le tirage » en même temps n’en font qu’un', async () => {
  const { g } = moteur('Giveaway');
  const s = scene();
  const gw = await lance(g, s);
  gw.participants = ['1', '2', '3'];
  await g.endGiveaway(s.client, gw);
  const avant = s.sent.length;
  const r = await Promise.allSettled([g.reroll(s.client, gw), g.reroll(s.client, gw)]);
  assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(s.sent.length, avant + 1);
});

test('Giveaway : réactions enlevées ou mises pendant la pause', async () => {
  const { g } = moteur('Giveaway');
  const s = scene();
  const gw = await lance(g, s, { mode: 'reaction', winnersCount: 5 });
  const retirees = [];
  const reaction = { message: { id: 'm1' }, emoji: { name: '🎉' }, client: s.client, users: { remove: async id => retirees.push(id) } };
  await g.onReaction(reaction, { id: '1' }, true);
  await g.pause(s.client, gw);
  await g.onReaction(reaction, { id: '2' }, true);
  assert.deepEqual(gw.participants, ['1']);
  assert.deepEqual(retirees, ['2']);
  // Quelqu'un a tout enlevé puis une seule personne a réagi : la réaction du bot n'y est plus.
  s.msg.reactions = { cache: new Collection([['x', { emoji: { name: '🎉' }, me: false, users: { fetch: async () => new Collection([['2', { id: '2' }], ['3', { id: '3' }]]) } }]]) };
  await g.unpause(s.client, gw);
  await g.endGiveaway(s.client, gw);
  assert.deepEqual([...gw.winners].sort(), ['1', '3'], 'la réaction posée en pause ne compte pas');

  const t = scene();
  const vide = await lance(g, t, { mode: 'reaction' });
  vide.participants = ['1'];
  t.msg.reactions = { cache: new Collection() };
  await g.endGiveaway(t.client, vide);
  assert.deepEqual(vide.winners, ['1'], 'plus de réaction sur le message : la liste gardée reste');
});

test('Giveaway : un vieux message n’est pas modifié à chaque clic ni à chaque réaction', async () => {
  const { g } = moteur('Giveaway');
  const s = scene();
  const gw = await lance(g, s);
  gw.postedAt = Date.now() - 55 * 60000;
  let reponse, maj = 0;
  const clic = { customId: `gw_join:${gw.id}`, guildId: G, user: { id: '1' }, member: s.gens['1'], isButton: () => true, reply: async p => { reponse = texte(p); }, update: async () => { maj++; } };
  await g.onInteraction(clic);
  assert.equal(maj, 0);
  assert.match(reponse, /Participants : 1/);
  const r = await lance(g, scene(), { mode: 'reaction' });
  r.postedAt = gw.postedAt; r.messageId = 'vieux';
  await g.onReaction({ message: { id: 'vieux' }, emoji: { name: '🎉' }, client: s.client }, { id: '2' }, true);
  await new Promise(x => setTimeout(x, 650));
  assert.equal(s.edits.length, 0);
});

test('les conditions sont affichées, le refus dit laquelle manque, et la durée se change', async () => {
  const { g } = moteur('Gestion');
  const s = scene();
  const gw = await creer(g, s, { roleId: 'r1', blockRoles: ['r2'], minAgeDays: 3, joinDays: 2, boostersOnly: true, needVoice: true, bonus: [{ roleId: '123456789012345678', entries: 3 }] });
  for (const mot of ['Rôle demandé', 'Rôles exclus', 'Compte :', 'Sur le serveur', 'Booster', 'Vocal', 'Chances en plus']) assert.match(texte(s.sent[0]), new RegExp(mot));
  let refus;
  const clic = m => ({ customId: `gw_join:${gw.id}`, guildId: G, user: { id: '1' }, member: m, client: s.client, isButton: () => true, reply: async p => { refus = texte(p); }, update: async () => {}, followUp: async () => {} });
  await g.onInteraction(clic(s.gens['1']));
  assert.match(refus, /rôle <@&r1>/);
  const ok = { ...s.gens['1'], premiumSince: 1, roles: { cache: new Map([['r1', {}]]) } };
  await g.onInteraction(clic(ok));
  assert.deepEqual(gw.participants, ['1'], 'le vocal n’est regardé qu’au tirage');
  const fin = gw.endAt;
  s.gens['1'] = ok;
  await g.endGiveaway(s.client, gw);
  assert.deepEqual(gw.winners, [], 'pas en vocal');
  assert.ok(gw.endedAt < fin);
});

// Le panneau : un menu ouvre un formulaire, le brouillon est gardé, « Lancer » envoie le giveaway.
for (const bot of ['Giveaway', 'Gestion', 'Gestion V4']) {
  test(`${bot} : panneau, brouillon gardé, lancement et modification en cours`, async () => {
    const { dir, g } = moteur(bot);
    const s = scene();
    s.guild.channels.cache.get('c').permissionsFor = () => null;
    let vue, formulaire, dits = [];
    const inter = (action, extra = {}) => ({
      customId: `gw_p:h:${action}`, guildId: G, guild: s.guild, client: s.client, user: { id: 'h' }, message: { createdTimestamp: Date.now() },
      isButton: () => !extra.values && !extra.fields, isModalSubmit: () => !!extra.fields,
      update: async p => { vue = texte(p); }, editReply: async p => { vue = texte(p); }, deferUpdate: async () => {},
      reply: async p => dits.push(texte(p)), followUp: async p => dits.push(texte(p)), showModal: async m => { formulaire = m.toJSON(); }, ...extra,
    });
    const champs = v => ({ getTextInputValue: () => v, getSelectedChannels: () => new Collection([['c', s.ch]]) });
    await g.onInteraction(inter('set', { values: ['prize'] }));
    assert.equal(formulaire.custom_id, 'gw_p:h:set:prize');
    await g.onInteraction(inter('set:prize', { fields: champs('Une console') }));
    await g.onInteraction(inter('set:channel', { fields: champs() }));
    await g.onInteraction(inter('set:end', { fields: champs('2h') }));
    assert.match(vue, /Lot :\*\* Une console[^]*Durée :\*\* 2 h/);
    for (const key of Object.keys(require.cache)) if (key.startsWith(dir + path.sep)) { if (/store\.js$/.test(key)) require.cache[key].exports.flush?.(); delete require.cache[key]; }
    const g2 = require(path.join(dir, 'src/giveaway.js'));
    assert.match(texte(g2.panel.view(s.guild, 'h')), /Une console/, 'le brouillon survit au redémarrage');
    await g2.onInteraction(inter('launch', { user: { id: 'intrus' } }));
    assert.equal(s.sent.length, 0);
    await g2.onInteraction(inter('launch'));
    const gw = (g2.listForGuild || g2.list)(G)[0];
    assert.equal(gw.prize, 'Une console');
    const fin = gw.endAt;
    await g2.onInteraction(inter(`time:${gw.id}`, { fields: champs('-1h') }));
    assert.ok(Math.abs(fin - 3600000 - gw.endAt) < 2000);
    await g2.onInteraction(inter(`edit:${gw.id}:winners`, { fields: champs('3') }));
    await g2.onInteraction(inter(`edit:${gw.id}:prize`, { fields: champs('Deux consoles') }));
    assert.deepEqual([gw.winnersCount, gw.prize], [3, 'Deux consoles']);
    assert.match(s.edits.at(-1), /Deux consoles/);
    gw.participants = Array.from({ length: 20 }, (_, n) => `p${n}`);
    let liste;
    await g2.onInteraction({ customId: `gw_list:${gw.id}`, guildId: G, isButton: () => true, reply: async p => { liste = texte(p); } });
    assert.match(liste, /Total :\*\* 20[^]*15\. <@p14>[^]*Page 1 sur 2/);
  });
}

test('les giveaways d’un ancien fichier continuent et sont tirés au démarrage', async () => {
  const ancien = { id: 'abc', guildId: G, channelId: 'c', messageId: 'm1', hostId: 'h', prize: 'Ancien lot', winnersCount: 1, roleId: null, needVoice: false, statusText: null, title: '🎉 **GIVEAWAY** 🎉', emoji: null, showHost: true, imposedId: null, endAt: Date.now() - 1000, paused: false, ended: false, participants: ['1'], winners: [] };
  for (const bot of ['Gestion', 'Gestion V4']) {
    const dir = copieBot(bot);
    fs.writeFileSync(path.join(dir, 'data/guilds.json'), JSON.stringify({ [G]: { giveaways: { list: [ancien] } } }));
    const g = charge(dir, 'src/giveaway.js'), s = scene();
    s.sent.push({}); // le message existe déjà
    assert.equal(g.list(G)[0].prize, 'Ancien lot');
    await g.endGiveaway(s.client, g.list(G)[0]);
    assert.deepEqual(g.list(G)[0].winners, ['1']);
    assert.match(s.edits.at(-1), /## Ancien lot[^]*Participants :\*\* 1/);
    assert.doesNotMatch(s.edits.at(-1), /GIVEAWAY/);
  }
  const dir = copieBot('Giveaway');
  fs.writeFileSync(path.join(dir, 'data/giveaways.json'), JSON.stringify([{ messageId: 'm1', guildId: G, channelId: 'c', prize: 'Vieux format', winnerCount: 1, endAt: Date.now() - 1000 }]));
  const g = charge(dir, 'src/giveaway.js'), s = scene();
  s.msg.reactions = { cache: new Collection([['x', { emoji: { name: '🎉' }, me: true, users: { fetch: async () => new Collection([['2', { id: '2' }]]) } }]]) };
  await g.tick(s.client);
  assert.deepEqual(g.listForGuild(G)[0].winners, ['2']);
});

test('Gestion : un seul signalement par personne et par giveaway', async () => {
  const { dir, g } = moteur('Gestion');
  const s = scene();
  const gw = await creer(g, s);
  gw.participants = ['1'];
  await g.endGiveaway(s.client, gw);
  const report = charge(dir, 'src/gwreport.js'), store = charge(dir, 'src/store.js');
  store.get(G, 'gwreport', { staff: 's', n: 0 }).staff = 's';
  const recus = [], dits = [];
  const i = { customId: `gvr_send:${gw.id}`, guildId: G, user: { id: '1', username: 'u' }, guild: { channels: { cache: new Map([['s', { send: async p => recus.push(p) }]]) } }, fields: { getTextInputValue: () => 'Lot jamais reçu, vraiment.' }, deferReply: async () => {}, editReply: async p => dits.push(texte(p)), reply: async p => dits.push(texte(p)) };
  await Promise.all([report.onInteraction(i), report.onInteraction(i)]);
  assert.equal(recus.length, 1);
  assert.match(dits.join('\n'), /déjà signalé/);
});

test('Coin : le lot d’un giveaway est pris à qui le lance, et rendu sans participant', async () => {
  const dir = copieBot('Coin');
  const more = charge(dir, 'src/rp/more.js'), { account } = charge(dir, 'src/rp/store.js');
  const client = { token: 'x', db: { users: {} }, saveDB() {} };
  const RP = more;
  let fin;
  const msg = { id: 'm', channelId: 'c', createMessageComponentCollector: () => ({ on: (e, f) => { if (e === 'end') fin = f; } }), edit: async () => {} };
  const dire = async () => msg;
  const ctx = (isOwner, n) => ({ client, gid: G, me: 'j', args: [n, '60'], hasPerm: true, isOwner, p: '+', message: { channel: { send: dire }, reply: dire } });
  account(client, G, 'j').wallet = 500;
  await RP.giveaway(ctx(false, '900'));
  assert.equal(account(client, G, 'j').wallet, 500, 'pas assez : rien n’est lancé');
  await RP.giveaway(ctx(false, '300'));
  assert.equal(account(client, G, 'j').wallet, 200);
  await fin('time');
  assert.equal(account(client, G, 'j').wallet, 500, 'aucun participant : rendu');
  await RP.giveaway(ctx(false, '300'));
  await fin('messageDelete');
  assert.equal(account(client, G, 'j').wallet, 500, 'annulé : rendu');
  await RP.giveaway(ctx(true, '300'));
  assert.equal(account(client, G, 'j').wallet, 500, 'un owner ne paie pas');
});
