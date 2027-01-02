// Fiches d'aide, d'infos et de boutique (mission C) : sans Discord.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection, PermissionsBitField } = require('discord.js');
const { copieBot, copieManager, texte } = require('./outils');

const compte = p => {
  let n = 0;
  const voir = c => { n++; for (const x of c.components || []) voir(x); if (c.accessory) voir(c.accessory); };
  for (const c of p.components) voir(c.toJSON ? c.toJSON() : c);
  return n;
};
const charge = (dir, f) => require(path.join(dir, f));
const guild = () => ({ id: '100000000000000001', ownerId: '1', name: 'S', roles: { cache: new Collection() }, channels: { cache: new Collection() }, client: {} });

test('Gestion : l’aide tient une commande par ligne, 15 par page, avec la page d’une commande', () => {
  for (const nom of ['Gestion', 'Gestion publique']) {
    const c = charge(copieBot(nom, { prefix: '+' }), 'src/container.js'), g = guild();
    for (const key of ['home', 'all', 'moderation', 'gestionrole']) assert.ok(compte(c.renderHelp('1', key, { guild: g, client: {} })) < 40, `${nom} ${key}`);
    const une = texte(c.renderHelp('1', 'moderation', { guild: g, client: {} }));
    assert.match(une, /Page 1 sur \d/);
    assert.ok(une.split('\n').filter(l => /^`\+/.test(l)).length <= 15);
    assert.match(texte(c.renderHelp('1', 'moderation', { guild: g, client: {} }, 1)), /Page 2 sur \d/);
  }
});

test('Gestion V4 : +config montre chaque partie, et le menu à choix multiples enregistre les mêmes clés', async () => {
  const dir = copieBot('Gestion V4'), panel = charge(dir, 'src/panel.js'), automod = charge(dir, 'src/automod.js'), g = guild();
  const accueil = panel.renderHome(g, '1');
  assert.ok(compte(accueil) < 40);
  assert.match(texte(accueil), /\*\*Arrivées :\*\* désactivé/);
  for (const vue of Object.keys(panel.VIEWS)) assert.ok(compte(panel.renderView(g, vue, '1')) < 40, vue);
  let vu;
  const clic = (customId, values) => panel.onInteraction({ customId, values, guild: g, user: { id: '1' }, member: { permissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator) }, update: async p => { vu = p; } });
  await clic('pnl_amset:1', ['antilink', 'antispam']);
  const s = automod.settings(g.id);
  assert.deepEqual([s.antilink, s.antispam, s.anticaps], [true, true, false]);
  // Un ancien menu resté affiché ne change rien.
  await clic('pnl_am:1', ['antilink']);
  assert.equal(automod.settings(g.id).antilink, true);
  assert.match(texte(vu), /## Configuration/);
});

test('Coin : prix avec les milliers séparés, boutique par rayons', async () => {
  const coin = charge(copieBot('Coin', { prefix: '=' }), 'src/coin.js');
  const client = { config: { prefix: '=' }, db: { users: {}, shop: { g: [] } }, user: { id: '9' }, guilds: { cache: new Map() } };
  let vu;
  const message = {
    content: '=shop', author: { id: '1', username: 'a', bot: false }, guild: { id: 'g', roles: { cache: new Map() }, channels: { cache: new Map() } },
    member: { roles: { cache: new Map() } }, mentions: { users: new Map(), roles: new Map() }, channel: {},
    reply: async p => { vu = p; return { createMessageComponentCollector: () => ({ on() {} }) }; },
  };
  await coin.onMessage(message, client);
  assert.match(texte(vu), /portefeuille :\*\* 0 coins[\s\S]*\*\*Bar\*\* — 2 000 coins/);
});

test('/mybots : l’état et la date d’abord, puis un seul menu qui garde les mêmes contrôles', async () => {
  const dir = copieManager(), panels = charge(dir, 'utils/panels.js'), handlers = charge(dir, 'handlers/bots.js'), { data } = charge(dir, 'utils/db.js');
  const sub = { id: 3, ownerId: '42', product: 'Coin', name: 'Banque', expiresAt: Date.now() + 864e5 };
  data.subs.push(sub);
  const fiche = panels.buildManage(sub);
  assert.match(texte({ components: fiche }), /## Banque[\s\S]*\*\*État :\*\* arrêté[\s\S]*Fin de l’abonnement/);
  const menu = fiche.map(c => c.toJSON()).find(c => c.components?.[0]?.type === 3).components[0];
  assert.deepEqual(menu.options.map(o => o.value), ['start', 'stop', 'renew', 'status', 'token'], 'un bot arrêté se démarre, il ne se redémarre pas');
  // Un autre membre ne peut rien faire ; l’owner du manager ne renouvelle pas à la place du client.
  const essai = async (uid, value) => { let dit; await handlers.bot_do({ values: [value], user: { id: uid }, reply: async p => { dit = texte(p); }, update: async p => { dit = texte(p); } }, '3'); return dit; };
  assert.match(await essai('7', 'stop'), /introuvable/);
  assert.match(await essai('1', 'renew'), /introuvable/);
  assert.equal(sub.disabled, undefined);
});

test('Gestion V4 : le menu « Modifier » de +joinsettings répond', async () => {
  const js = charge(copieBot('Gestion V4', { prefix: '+' }), 'src/joinsettings.js'), g = guild();
  let vu;
  await js.openInteraction({ guild: g, user: { id: '1' }, reply: async p => { vu = p; }, fetchReply: async () => ({ id: 'm1' }) });
  const choisir = v => js.onInteraction({
    customId: 'jst_menu', values: [v], guild: g, user: { id: '1' }, message: { id: 'm1' },
    isStringSelectMenu: () => true, isChannelSelectMenu: () => false, isButton: () => false, isModalSubmit: () => false,
    update: async p => { vu = p; }, reply: async p => { vu = p; }, showModal: async m => { vu = m.toJSON(); },
  });
  await choisir('channel');
  assert.match(JSON.stringify(vu.components), /jst_channel/);
  await choisir('dm');
  assert.match(JSON.stringify(vu.components), /jst_type_normal/);
  await choisir('del');
  assert.equal(vu.custom_id, 'jst_m_del');
});

test('Gestion V4 : un modérateur ne sanctionne pas un membre au-dessus de lui, un owner si', async () => {
  const core = charge(copieBot('Gestion V4'), 'src/core.js');
  const membre = (id, position) => ({ id, roles: { highest: { position } }, user: { username: id } });
  const cible = membre('300000000000000003', 5), g = { ...guild(), members: { me: membre('9', 10), cache: new Collection([[cible.id, cible]]), fetch: async () => null } };
  const ctx = (id, position) => ({ guild: g, author: { id }, member: membre(id, position), client: { user: { id: '9' } } });
  await assert.rejects(core.resolveMember(ctx('200000000000000002', 5), cible.id), /égal au tien/);
  assert.equal(await core.resolveMember(ctx('200000000000000002', 6), cible.id), cible);
  assert.equal(await core.resolveMember(ctx('1', 0), cible.id), cible);
});

test('Gestion V4 : deux clics sur « Ouvrir un ticket » ne créent qu’un salon', async () => {
  const dir = copieBot('Gestion V4'), run = charge(dir, 'src/ticketrun.js'), T = charge(dir, 'src/ticketdata.js'), g = guild();
  T.get(g.id).options.push({ id: 'o1', name: 'Aide', openMessage: 'Bonjour', accessRoles: [], mentionRoles: [], motifs: [] });
  let crees = 0;
  g.members = { me: { id: '9' } };
  g.channels.create = async () => { await new Promise(r => setImmediate(r)); const id = `c${++crees}`; const c = { id, send: async () => ({ pin: async () => {} }) }; g.channels.cache.set(id, c); return c; };
  const dit = [];
  const clic = () => {
    const i = {
      customId: 'tk_open:o1', guild: g, member: { id: '5', user: { username: 'a', tag: 'a' }, roles: { cache: new Collection() } }, isButton: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false,
      reply: async p => { dit.push(texte(p)); }, deferReply: async () => { i.deferred = true; }, editReply: async p => { dit.push(texte(p)); },
    };
    return run.onInteraction(i);
  };
  await Promise.all([clic(), clic()]);
  assert.equal(crees, 1);
  assert.match(dit.join('\n'), /déjà en cours/);
});

test('Gestion V4 : deux suggestions à la fois ont deux numéros, et le texte part tel quel', async () => {
  const sg = charge(copieBot('Gestion V4'), 'src/suggestions.js'), g = guild(), marques = [];
  globalThis.__glowBrut = x => { if (typeof x === 'function') return x(); marques.push(x.toJSON().content); return x; };
  const ch = { id: 'c', isTextBased: () => true, send: async () => { await new Promise(r => setImmediate(r)); return { id: 'm' }; } };
  g.channels.cache.set('c', ch);
  sg.setConfig(g.id, { enabled: true, channelId: 'c' });
  const [a, b] = await Promise.all([sg.create(g, { id: '1', tag: 'a' }, 'Un salon musique'), sg.create(g, { id: '2', tag: 'b' }, 'Un rôle bleu')]);
  delete globalThis.__glowBrut;
  assert.deepEqual([a.item.id, b.item.id], [1, 2]);
  assert.equal(sg.config(g.id).items.length, 2);
  assert.ok(marques.some(t => t.startsWith('Un salon musique')));
});

test('Gestion V4 : le container des tickets s’arrête avant la limite de texte de Discord', async () => {
  const dir = copieBot('Gestion V4'), tk = charge(dir, 'src/tickets.js'), T = charge(dir, 'src/ticketdata.js'), g = guild();
  const dit = [];
  const ajouter = () => tk.onInteraction({
    customId: 'tkb_m_ctext:1', user: { id: '1' }, guild: g, member: { permissions: new PermissionsBitField(PermissionsBitField.Flags.Administrator) },
    isButton: () => false, isStringSelectMenu: () => false, isChannelSelectMenu: () => false, isRoleSelectMenu: () => false, isModalSubmit: () => true,
    fields: { getTextInputValue: () => 'a'.repeat(1900) }, reply: async p => { dit.push(texte(p)); }, update: async () => {},
  });
  await ajouter(); await ajouter(); await ajouter();
  assert.equal(T.get(g.id).panel.container.length, 2);
  assert.match(dit.join(), /4 000 caractères/);
});

test('Gestion V4 : renommer son vocal répond avant que Discord ait renommé', async () => {
  const tv = charge(copieBot('Gestion V4'), 'src/tempvoice.js'), g = guild(), ordre = [];
  const channel = { id: 'v', name: 'a', guild: g, userLimit: 0, members: new Collection(), setName: async () => { ordre.push('renommé'); } };
  g.channels.cache.set('v', channel);
  g.members = { cache: new Collection([['1', { id: '1', displayName: 'A', user: { id: '1' } }]]), me: { id: '9' } };
  tv.state(g.id).channels.v = { ownerId: '1' };
  await tv.onInteraction({
    customId: 'tv_m_rename:v', guild: g, user: { id: '1' }, fields: { getTextInputValue: () => 'Salon' }, isFromMessage: () => false,
    deferReply: async () => { ordre.push('attente'); }, editReply: async p => { ordre.push(texte(p).includes('renommé') ? 'réponse' : texte(p)); },
  });
  assert.deepEqual(ordre, ['attente', 'renommé', 'réponse']);
});

test('Gestion V4 : +channels et +onepage tiennent en pages, sans rien couper', async () => {
  const dir = copieBot('Gestion V4', { prefix: '+' }), pages = charge(dir, 'src/pages.js'), g = guild();
  const envois = [], ctx = { guild: g, author: { id: '1' }, channel: { send: async p => { envois.push(p); } } };
  for (let i = 0; i < 300; i++) g.channels.cache.set(`${100000000000000000n + BigInt(i)}`, { id: `${100000000000000000n + BigInt(i)}`, type: 0, rawPosition: i });
  const channels = charge(dir, 'src/cmds/general.js').find(c => c.name === 'channels');
  await channels.execute(ctx);
  assert.match(texte(envois[0]), /Page 1 sur 21/);
  await charge(dir, 'src/cmds/onepage.js')[0].execute(ctx);
  assert.equal(envois.length, 2);
  const id = envois[1].components[0].toJSON().components.flatMap(c => c.components || []).map(b => b.custom_id).find(Boolean);
  let vu = envois[1], tout = texte(vu);
  for (let n = 1; n < 10 && id; n++) {
    await pages.onInteraction({ customId: id.replace(/-?\d+$/, n), user: { id: '1' }, update: async p => { vu = p; }, reply: async () => {} });
    assert.ok(texte(vu).length < 4000);
    tout += texte(vu);
  }
  for (const c of charge(dir, 'src/prefix.js').list()) assert.ok(tout.includes(`+${c.name}\``), c.name);
});

const coinMsg = (content, sorties) => ({
  content, author: { id: '100000000000000005', username: 'a', bot: false }, guild: { id: 'g', roles: { cache: new Map() }, channels: { cache: new Map() } },
  member: { roles: { cache: new Map() } }, mentions: { users: new Map([['100000000000000005', { id: '100000000000000005', bot: false }]]), roles: new Map() }, channel: {},
  reply: async p => { sorties.push(texte(p)); return { createMessageComponentCollector: () => ({ on() {} }) }; },
});

test('Coin : pas de réputation à soi-même, et « Cinéma » s’écrit avec son accent', async () => {
  const coin = charge(copieBot('Coin', { prefix: '=' }), 'src/coin.js'), sorties = [];
  const client = { config: { prefix: '=' }, db: { users: {}, shop: { g: [] } }, user: { id: '9' }, users: { cache: new Map() }, guilds: { cache: new Map() } };
  await coin.onMessage(coinMsg('=rep <@100000000000000005>', sorties), client);
  assert.equal(client.db.users['g-100000000000000005'].rep, 0);
  client.db.users['g-100000000000000005'].wallet = 50000;
  await coin.onMessage(coinMsg('=buy cinéma', sorties), client);
  assert.deepEqual(client.db.users['g-100000000000000005'].bats, ['cinema']);
  assert.match(sorties.at(-1), /\*\*Cinéma\*\*/);
});

test('Coin : une enchère que Discord refuse d’afficher rend l’objet', async () => {
  const dir = copieBot('Coin', { prefix: '=' }), more = charge(dir, 'src/rp/more.js');
  const client = { db: { users: {} }, token: 'x' };
  const a = charge(dir, 'src/rp/store.js').account(client, 'g', '1');
  a.items = ['Vélo'];
  await assert.rejects(more.enchere({ client, gid: 'g', me: '1', p: '=', args: ['vélo', '10'], message: { reply: async () => { throw new Error('refusé'); }, channel: {} } }));
  assert.deepEqual([a.items, client.db.escrow], [['Vélo'], {}]);
});

test('Manager : /bots et /mesbots montrent tout, dix par page, sans laisser voir à un autre', async () => {
  const dir = copieBot('Manager'), store = charge(dir, 'src/store.js'), bots = charge(dir, 'commands/bots.js'), mes = charge(dir, 'commands/mesbots.js');
  const subs = Array.from({ length: 33 }, (_, k) => ({ id: k + 1, ownerId: '5', product: 'Coin', expiresAt: Date.now() + 864e5 }));
  store.list = () => subs;
  let vu;
  const i = uid => ({ user: { id: uid }, options: { getUser: () => null }, reply: async p => { vu = p; }, update: async p => { vu = p; } });
  await bots.execute(i('1'));
  assert.match(texte(vu), /Page 1 sur 4/);
  await bots.page(i('1'), '', '3');
  assert.match(texte(vu), /\*\*#1 Coin\*\*/);
  await mes.execute(i('5'));
  assert.match(texte(vu), /Page 1 sur 4[\s\S]*\[Suivant\]/);
  await mes.page(i('5'), '5', '3');
  assert.match(texte(vu), /\*\*#33 Coin\*\*/);
  await bots.page(i('5'), '', '1');
  assert.match(texte(vu), /Seul le propriétaire/);
});

test('/manager liste tient en pages et /owner répond en une phrase', async () => {
  const dir = copieManager(), manager = charge(dir, 'commands/manager.js'), owners = charge(dir, 'utils/botowners.js'), { data } = charge(dir, 'utils/db.js');
  for (let id = 1; id <= 23; id++) data.subs.push({ id, ownerId: '42', product: 'Manager', expiresAt: Date.now() + 864e5 });
  let vu;
  const clic = uid => manager.mgr_list({ user: { id: uid }, update: async p => { vu = p; }, reply: async p => { vu = p; } }, '2');
  await clic('1');
  assert.match(texte(vu), /\*\*#23 [\s\S]*Page 3 sur 3/);
  await clic('42');
  assert.match(texte(vu), /Réservé aux owners/);
  const bot = copieBot('Stats');
  let sorti;
  await owners.slash({ ownerId: '1' }, bot).execute({ isChatInputCommand: () => true, user: { id: '1' }, options: { getSubcommand: () => 'add', getUser: () => ({ id: '100000000000000005' }) }, reply: async p => { sorti = texte(p); } });
  assert.equal(sorti, '<@100000000000000005> est maintenant owner du bot : il a accès à toutes les commandes.');
});

test('Tickets de vente : deux envois à la fois ne créent qu’un ticket', async () => {
  const dir = copieManager(), T = charge(dir, 'utils/ticket.js'), { data } = charge(dir, 'utils/db.js'), g = guild();
  data.settings = { [g.id]: { ticketCategory: 'cat' } };
  g.channels.cache.set('cat', { id: 'cat' });
  let n = 0;
  g.channels.create = async () => { await new Promise(r => setImmediate(r)); const c = { id: `t${++n}`, send: async () => ({}) }; g.channels.cache.set(c.id, c); return c; };
  const i = { guild: g, user: { id: '7', username: 'a' }, client: { user: { id: '9' } } };
  const [a, b] = await Promise.all([T.createTicket(i, 'bug', { title: 'x', details: 'y' }), T.createTicket(i, 'bug', { title: 'x', details: 'y' })]);
  assert.equal(n, 1);
  assert.ok(a.channel);
  assert.match(b.error, /déjà un ticket/);
});
