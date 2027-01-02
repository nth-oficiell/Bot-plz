// Les panneaux refaits : Voice Master, Sanction, Musique, Stats, Ghost backup.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection } = require('discord.js');
const { copieBot, texte } = require('./outils');

const charge = (dir, f) => require(path.join(dir, f));
const tout = p => p.components.map(c => c.toJSON());
const composants = p => { const n = c => 1 + [...(c.components || []), c.accessory].filter(Boolean).reduce((a, x) => a + n(x), 0); return tout(p).reduce((a, c) => a + n(c), 0); };
const menus = p => tout(p).flatMap(c => c.components).filter(c => c.type === 1).flatMap(r => r.components).filter(x => x.type === 3);

test('Voice Master : le panneau dit l’état du salon, ses menus valent les anciens boutons', async () => {
  const dir = copieBot('Voice Master'), tv = charge(dir, 'src/lib/tempvoc.js'), db = charge(dir, 'src/lib/db.js');
  const salon = { id: 'v', name: 'Coin', userLimit: 4, guild: { id: 'g' }, members: new Collection([['u', {}]]), permissionOverwrites: { cache: new Map() } };
  db.get().temp.v = { guildId: 'g', ownerId: 'u' };
  const p = tv.panelPayload(salon);
  assert.match(texte(p), /Propriétaire :\*\* <@u>[\s\S]*Membres :\*\* 1[\s\S]*4 places[\s\S]*ouvert, visible/);
  assert.deepEqual(menus(p).map(m => m.options.length), [9, 7]);
  assert.ok(composants(p) < 40);
  assert.doesNotMatch(texte(tv.panelPayload(null)), /Propriétaire/);
  const clic = async (customId, values, user = 'u') => {
    const vu = {};
    await tv.handle({ config: { owners: [] }, user: { id: 'bot' } }, {
      customId, values, user: { id: user }, member: { voice: { channel: salon } }, channel: { id: 'c' },
      isChannelSelectMenu: () => false, isButton: () => !values, isStringSelectMenu: () => !!values, isUserSelectMenu: () => false, isModalSubmit: () => false,
      showModal: async m => { vu.fenetre = m.data.custom_id; }, reply: async r => { vu.reponse = texte(r); },
    });
    return vu;
  };
  assert.equal((await clic('tvs_salon', ['name'])).fenetre, 'tvm_name');
  assert.equal((await clic('tv_name')).fenetre, 'tvm_name', 'les boutons déjà posés répondent toujours');
  assert.match((await clic('tvs_salon', ['name'], 'autre')).reponse, /propriétaire/);
  assert.deepEqual(await clic('tvs_salon', ['delconfirm']), {}, 'la suppression ne se confirme pas depuis le menu');
});

test('Sanction : l’aide a un menu de thèmes, le grade et la gestion montrent le choix en cours', () => {
  const ui = charge(copieBot('Sanction'), 'utils/components.js');
  const aide = ui.buildHelpEmbed('staff', 6, ['user'], 1);
  assert.equal(menus(aide)[0].options.find(o => o.default).value, 'staff');
  const cible = { id: '1', username: 'a', displayAvatarURL: () => 'https://exemple.fr/a.png' };
  const db = { perms: { 2: ['r2'] }, gestions: { abus: ['ga'] } }, membre = { roles: { cache: new Set(['r2', 'ga']) } };
  assert.equal(ui.rankOf(membre, db), 2);
  assert.equal(ui.gestionOf(membre, db), 'abus');
  const grade = ui.buildRankEmbed(cible, 2, db);
  assert.match(texte(grade), /Donner la perm 2/);
  assert.equal(menus(ui.buildGestionEmbed(cible, db, null, 'abus'))[0].options.find(o => o.default).value, 'abus');
  assert.ok(composants(grade) < 40);
});

for (const bot of ['Musique', 'Musique V2']) test(`${bot} : le lecteur, la file par pages et le menu de répétition`, async () => {
  const dir = copieBot(bot), lecteur = charge(dir, 'src/player.js'), music = charge(dir, 'src/music.js'), boutons = charge(dir, 'src/buttons.js');
  const morceau = n => ({ title: `Titre ${n}`, author: 'Nova', duration: 200, url: 'https://exemple.fr/t', thumbnail: 'https://exemple.fr/p.png', __raw: { requester: { id: '7' } } });
  const s = { current: morceau(0), queue: Array.from({ length: 23 }, (_, n) => morceau(n + 1)), loop: 'off', volume: 100, voiceChannelId: 'v', player: {} };
  const carte = lecteur.playerCard(s);
  assert.match(texte(carte), /Titre 0[\s\S]*Nova[\s\S]*3:20[\s\S]*<@7>[\s\S]*Titre 1[\s\S]*\[Pause\][\s\S]*\[Suivant\][\s\S]*\[Arrêter\]/);
  assert.equal(menus(carte)[0].options.find(o => o.default).value, 'loop-off');
  assert.ok(composants(carte) < 40);
  assert.match(texte(lecteur.queueCard(s, 3)), /\*\*21\.\*\* Titre 21[\s\S]*\[3\/3\]/);
  assert.doesNotMatch(texte(lecteur.queueCard({ ...s, queue: [] })), /Précédent/);
  music.states.set('g', s);
  const vu = [];
  await boutons.run('menu', { guildId: 'g', values: ['loop-queue'], member: { voice: { channel: { id: 'v' } } }, deferUpdate: async () => {}, followUp: async r => vu.push(texte(r)) }, {});
  assert.equal(s.loop, 'queue');
  assert.match(vu[0], /file/);
  music.states.delete('g');
});

test('Stats : classement au menu, aide sur une ligne avec « Essayer une commande »', async () => {
  const dir = copieBot('Stats'), cmds = charge(dir, 'src/cmds.js'), run = charge(dir, 'src/run.js');
  const guild = { id: 'g', name: 'G', members: { cache: new Map() } };
  const classement = await cmds.C.leaderboard.build(guild, { by: 'u', k: 'v', p: '14', pg: '0' });
  assert.equal(menus(classement)[0].options.find(o => o.default).value, 'v');
  assert.ok(composants(classement) < 40);
  const aide = await cmds.C.help.build(guild, { by: 'u', v: 'cat', x: 'stats', pg: '0' });
  const essai = menus(aide).find(m => m.placeholder === 'Essayer une commande');
  assert.ok(essai.options.some(o => o.value === 'profile'));
  assert.ok(composants(aide) < 40);
  const essaie = async (gate) => {
    let vu = null;
    await run.interaction({ guild, customId: essai.custom_id, values: ['leaderboard'], user: { id: 'u' }, channelId: 'c', member: {}, client: { commandGate: async () => gate }, isModalSubmit: () => false, deferReply: async () => {}, editReply: async r => { vu = texte(r); } });
    return vu;
  };
  assert.match(await essaie(true), /Classement/);
  assert.equal(await essaie(false), null, 'une commande refusée sur le serveur ne s’essaie pas');
});

test('Ghost : le panneau de sauvegarde n’a plus de bouton sans texte', () => {
  const p = charge(copieBot('Ghost backup JS'), 'src/panel.js').panelPayload(['roles']);
  assert.match(texte(p), /\[Retour\]\n\[Créer la sauvegarde\]/);
  assert.equal(menus(p)[0].options.filter(o => o.default).length, 1);
});

test('Shield : l’aide montre un thème à la fois, changé par son auteur seulement', async () => {
  const dir = copieBot('Shield'), aide = charge(dir, 'src/commands/help.js');
  const membre = { id: 'u', guild: { ownerId: 'u' }, roles: { cache: new Collection() }, permissions: { has: () => false } };
  const p = aide.page(membre, {}, 'u', 1);
  assert.equal(menus(p)[0].options.find(o => o.default).value, '1');
  assert.ok(composants(p) < 40);
  let refus = null, neuf = null;
  const clic = uid => aide.handler.handle({ user: { id: uid }, member: membre, client: {}, values: ['2'], reply: async r => { refus = texte(r); }, update: async r => { neuf = r; } }, ['page', 'u']);
  await clic('autre'); assert.match(refus, /pas à toi/); assert.equal(neuf, null);
  await clic('u'); assert.equal(menus(neuf)[0].options.find(o => o.default).value, '2');
});

// Faux clic de bouton ou de menu sur une fiche Sanction, par un membre ayant la perm `perm`.
function sanction() {
  const dir = copieBot('Sanction');
  const db = charge(dir, 'utils/db.js'), event = charge(dir, 'events/interactionCreate.js');
  const cible = '100000000000000009';
  const guild = { id: 'g', ownerId: 'x', roles: { cache: new Map() }, channels: { cache: new Map() }, members: { fetch: async () => membre, cache: new Map() }, iconURL: () => null };
  const membre = { id: cible, roles: { cache: new Collection(), add: async () => {}, remove: async () => {} } };
  const client = { user: {}, users: { fetch: async id => ({ id, username: 'cible', displayAvatarURL: () => 'https://exemple.fr/a.png' }) } };
  const moi = perm => ({ id: 'moi', guild, roles: { cache: new Map([[`perm${perm}`, {}]]) } });
  for (let p = 1; p <= 12; p++) db.getDb().perms[p] = [`perm${p}`];
  const clic = async (customId, perm, values) => {
    const vu = {};
    const recu = cle => async p => { vu[cle] = texte(p); vu.payload = p; };
    await event.execute({
      customId, values, guild, guildId: 'g', member: moi(perm), user: { id: 'moi' },
      isButton: () => !values, isStringSelectMenu: () => !!values,
      reply: recu('reponse'), update: recu('fiche'), editReply: recu('fiche'), followUp: recu('reponse'), deferUpdate: async () => {},
    }, client);
    return vu;
  };
  const commande = async (nom, perm, opts = {}) => {
    let p;
    await charge(dir, `commands/${nom}.js`).execute({
      guild, guildId: 'g', member: moi(perm), user: { id: 'moi' }, client,
      options: { getUser: () => opts.user || null, getString: n => opts[n] ?? null, getInteger: n => opts[n] ?? null },
      reply: async r => { p = r; },
    });
    return p;
  };
  return { dir, db, client, guild, membre, cible, clic, commande };
}

test('Sanction : absences et liste des commandes en pages, rien n’est coupé', async () => {
  const { db, clic, commande } = sanction();
  for (let n = 1; n <= 30; n++) db.getDb().absences[`u${n}`] = { userId: `u${n}`, raison: `raison ${n} ${'x'.repeat(400)}`, duree: '1 jour', date: 'x' };
  const p = await commande('absencelist', 5);
  assert.match(texte(p), /raison 12 [^]*\[1\/3\]/);
  assert.match((await clic('absencelist_next_2', 5)).fiche, /\*\*30\.\*\* <@u30>/);
  assert.match((await clic('absencelist_next_1', 4)).reponse, /Perm 5/);
  const tout = await commande('onepage', 0);
  assert.match(texte(tout), /`\/avert` Avertir un membre[^]*\[1\/3\]/);
  assert.match((await clic('onepage_next_2', 0)).fiche, /`\/warn`/);
});

test('Sanction : on ne donne pas une perm au-dessus de la sienne', async () => {
  const { clic, membre } = sanction();
  const donnes = [];
  membre.roles.add = async r => donnes.push(r);
  assert.match((await clic('rank_apply_100000000000000009_12', 6)).reponse, /Perm 6/);
  assert.deepEqual(donnes, []);
  await clic('rank_apply_100000000000000009_6', 6);
  assert.deepEqual(donnes, ['perm6']);
  membre.roles.cache.set('perm9', {});
  assert.match((await clic('rank_apply_100000000000000009_1', 6)).reponse, /au-dessus/);
});

test('Sanction : au-delà de 25 les plus récentes restent supprimables, et l’avertissement lié part avec', async () => {
  const { db, cible, clic, commande } = sanction();
  const d = db.getDb();
  d.sanctions[cible] = Array.from({ length: 30 }, (_, n) => ({ id: `s${n}`, type: 'Warn', reason: `r${n}`, date: 'x' }));
  d.sanctions[cible][29] = { id: 's29', avertId: 'a1', type: 'Avertissement', reason: 'spam', date: 'x' };
  d.avertissements[cible] = [{ id: 'a1', reason: 'spam', date: 'x' }];
  const p = await commande('delsanction', 7, { user: { id: cible, displayAvatarURL: () => 'https://exemple.fr/a.png' } });
  const options = menus(p)[0].options;
  assert.deepEqual([options.length, options.at(-1).value, options.at(-1).label], [25, 's29', '30. Avertissement - x']);
  const vu = await clic(`delsanction_select_${cible}`, 7, ['s29']);
  assert.match(vu.fiche, /Sanction supprimée/);
  assert.equal(menus(vu.payload).length, 0, 'le menu périmé disparaît');
  assert.deepEqual([d.sanctions[cible].length, d.avertissements[cible].length], [29, 0]);
});

test('Sanction : /raison corrige les deux listes, un mute revient avec le membre', async () => {
  const { dir, db, cible, membre, guild, commande } = sanction();
  const d = db.getDb();
  d.sanctions[cible] = [{ id: 's1', avertId: 'a1', type: 'Avertissement', reason: 'un', moderator: 'moi', date: 'x' }];
  d.avertissements[cible] = [{ id: 'a1', reason: 'un', moderator: 'moi', date: 'x' }];
  await commande('raison', 1, { user: { id: cible, displayAvatarURL: () => 'https://exemple.fr/a.png' }, raison: 'deux' });
  assert.equal(d.avertissements[cible][0].reason, 'deux');
  const rendus = [];
  d.muteRole = 'muet';
  d.mutes[cible] = { userId: cible };
  guild.roles.cache.set('muet', {});
  await charge(dir, 'events/guildMemberAdd.js').execute({ id: cible, guild, roles: { add: async r => rendus.push(r) } });
  assert.deepEqual(rendus, ['muet']);
});

test('Voice Master : revenir par le générateur ne supprime pas son salon', async () => {
  const dir = copieBot('Voice Master'), tv = charge(dir, 'src/lib/tempvoc.js'), db = charge(dir, 'src/lib/db.js');
  let supprime = false;
  const salon = { id: 'a', members: new Collection(), delete: async () => { supprime = true; } };
  const guild = { id: 'g', channels: { cache: new Map([['a', salon]]) } };
  const member = { id: 'u', user: { bot: false }, voice: { setChannel: async () => {} } };
  db.get().generators.g = 'gen';
  db.get().temp.a = { guildId: 'g', ownerId: 'u' };
  await tv.onVoiceState({}, { channelId: 'a', channel: salon }, { channelId: 'gen', guild, member });
  assert.equal(supprime, false);
  await tv.onVoiceState({}, { channelId: 'a', channel: salon }, { channelId: null, guild, member });
  assert.equal(supprime, true, 'le salon vide part toujours quand on le quitte');
});

test('Voice Master : un vieux panneau fixe n’est ni renvoyé ni supprimé au clic', async () => {
  const dir = copieBot('Voice Master'), tv = charge(dir, 'src/lib/tempvoc.js');
  const vu = [];
  const message = { id: 'm', channelId: 'texte', createdTimestamp: 0, channel: { send: async () => { vu.push('envoi'); return { id: 'n' }; } }, delete: async () => vu.push('suppression'), edit: async () => vu.push('modif') };
  await tv.handle({ config: { owners: [] }, user: { id: 'bot' } }, {
    customId: 'tvs_salon', values: ['name'], user: { id: 'u' }, member: { voice: { channel: null } }, channel: { id: 'texte' }, message,
    isChannelSelectMenu: () => false, isButton: () => false, isStringSelectMenu: () => true, reply: async () => {},
  });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(vu, []);
});

for (const bot of ['Musique', 'Musique V2']) test(`${bot} : l’aide a un menu de thèmes, /seek comprend les heures, le lecteur privé se rafraîchit`, async () => {
  const dir = copieBot(bot), commandes = charge(dir, 'src/commands.js'), boutons = charge(dir, 'src/buttons.js'), music = charge(dir, 'src/music.js'), lecteur = charge(dir, 'src/player.js');
  assert.equal(commandes.parseTime('1:02:03'), 3723);
  assert.equal(commandes.parseTime('2:05'), 125);
  const client = { user: {}, application: { commands: { fetch: async () => [] } } };
  const page = await commandes.helpPage({ guildId: 'g' }, client, 1);
  assert.match(texte(page), /\*\*La file\*\*\n`\/queue`/);
  assert.equal(menus(page)[0].options.find(o => o.default).value, '1');
  let maj;
  await boutons.run('help', { guildId: 'g', values: ['3'], update: async p => { maj = texte(p); } }, client);
  assert.match(maj, /Le bot/);
  const morceau = { title: 'Titre', duration: 10, __raw: {} };
  const s = { guildId: 'g', current: morceau, queue: [], loop: 'off', volume: 100, voiceChannelId: 'v', player: {} };
  music.states.set('g', s);
  const vu = [];
  await boutons.run('menu', {
    values: ['queue'], guildId: 'g', deferred: true, followUp: async () => {}, webhook: { editMessage: async () => vu.push('privé') },
    message: { id: 'm', createdTimestamp: Date.now(), flags: { has: () => true }, components: lecteur.playerCard(s).components, edit: async () => vu.push('salon') },
  }, client);
  assert.deepEqual(vu, ['privé']);
  music.states.delete('g');
});

test('Blacklist : seul le premier mot désigne la personne, jamais une mention de la raison ni un bout de pseudo', async () => {
  const { findUser } = charge(copieBot('Blacklist'), 'src/utils/find.js');
  const victime = { id: '222222222222222222', username: 'maxime', displayName: 'Maxime' };
  const cache = new Collection([[victime.id, victime]]);
  const client = { users: { cache, fetch: async id => ({ id }) } };
  const message = { mentions: { users: new Collection([[victime.id, victime]]) } };
  assert.equal((await findUser(client, message, ['111111111111111111', `<@${victime.id}>`])).id, '111111111111111111');
  assert.equal(await findUser(client, message, ['max']), null);
  assert.equal((await findUser(client, message, ['Maxime'])).id, victime.id);
  assert.equal((await findUser(client, message, [`<@!${victime.id}>`])).id, victime.id);
});

test('Des données abîmées sont gardées de côté, jamais écrasées', () => {
  const fs = require('fs');
  for (const [bot, fichier, lire] of [
    ['Giveaway', 'giveaways.json', d => charge(d, 'src/giveaway.js').listForGuild('g')],
    ['Stats', 'stats.json', d => charge(d, 'src/tracker.js').since('g')],
  ]) {
    const dir = copieBot(bot);
    fs.writeFileSync(path.join(dir, 'data', fichier), '{abîmé');
    lire(dir);
    assert.ok(fs.readdirSync(path.join(dir, 'data')).some(f => f.startsWith(`${fichier}.abime-`)), bot);
  }
});

test('Ghost : restaurer demande Administrateur, et aucun emoji d’un serveur précis', async () => {
  const dir = copieBot('Ghost backup JS'), cmd = charge(dir, 'commands/backup.js');
  const { PermissionsBitField, PermissionFlagsBits: P } = require('discord.js');
  let dit;
  await cmd.execute({
    guild: { id: 'g', ownerId: 'x' }, user: { id: 'u' }, member: { permissions: new PermissionsBitField(P.ManageGuild) },
    options: { getSubcommand: () => 'restaurer', getString: () => '1', getBoolean: () => true },
    reply: async p => { dit = texte(p); },
  });
  assert.match(dit, /Administrateur/);
  const lecture = charge(dir, 'src/panel.js').progressPayload(['roles', 'channels'], new Map([['roles', true]]));
  assert.doesNotMatch(texte(lecture), /<a?:\w+:\d+>/);
  assert.match(texte(lecture), /\*\*Rôles :\*\* fait/);
  assert.match(texte(lecture), /\*\*Salons :\*\* \*en cours\*/);
});

test('Ghost : compte rendu envoyé en privé si le salon a disparu, sauvegardes illisibles gardées', async () => {
  const dir = copieBot('Ghost backup JS'), fs = require('node:fs'), path = require('node:path');
  charge(dir, 'src/backup.js').restoreGuild = async () => ({ errors: [] });
  const store = charge(dir, 'src/store.js');
  store.get = () => ({ id: '1', name: 'S', data: {} });
  store.summarize = () => ({ modules: [] });
  const prive = [];
  let vu = 0;
  await charge(dir, 'commands/backup.js').execute({
    guild: { id: 'g', ownerId: 'u' }, member: { permissions: { has: () => true } }, user: { id: 'u', send: async p => prive.push(texte(p)) },
    options: { getSubcommand: () => 'restaurer', getString: () => '1', getBoolean: () => true },
    deferReply: async () => {},
    // la première réponse passe, puis le salon est supprimé par la restauration
    editReply: async () => { if (vu++) throw new Error('Unknown Message'); },
  });
  assert.match(prive.join(), /Restauration terminée/);
});

test('Ghost : un fichier de sauvegardes abîmé est mis de côté, pas écrasé', () => {
  const dir = copieBot('Ghost backup JS'), fs = require('node:fs'), path = require('node:path');
  const store = charge(dir, 'src/store.js');
  const data = path.join(dir, 'data');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'backups.json'), '{abîmé');
  store.list('g');
  assert.ok(fs.readdirSync(data).some(n => n.startsWith('backups.json.abime-')));
});

test('OAuth2 : /tuto par étapes avec un menu réservé à la personne', async () => {
  const dir = copieBot('OAuth2 Restore'), tuto = charge(dir, 'commands/tuto.js'), menu = charge(dir, 'events/interactionCreate.js');
  for (let n = 0; n < tuto.STEPS.length; n++) {
    const lu = texte(tuto.page(n, 'u'));
    assert.ok(lu.split('\n').length <= 25 && lu.length < 2000, `étape ${n + 1}`);
    assert.strictEqual((lu.match(/```/g) || []).length % 2, 0);
  }
  let vu, refus;
  const clic = id => ({ customId: 'tuto:u', values: ['4'], user: { id }, isStringSelectMenu: () => true, update: async p => { vu = texte(p); }, reply: async p => { refus = texte(p); } });
  await menu.execute(clic('autre'));
  assert.ok(!vu && /\/tuto/.test(refus));
  await menu.execute(clic('u'));
  assert.match(vu, /Pour les membres/);
});

test('OAuth2 : la liste des membres abîmée est gardée, deux /restore ne se marchent pas dessus', async () => {
  const dir = copieBot('OAuth2 Restore', { clientSecret: 's' }), fs = require('node:fs'), path = require('node:path');
  const data = path.join(dir, 'data');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'members.json'), '{abîmé');
  const store = charge(dir, 'src/store.js');
  assert.strictEqual(store.count(), 0);
  assert.ok(fs.readdirSync(data).some(n => n.startsWith('members.json.abime-')));
  store.saveMember('1', 'a', { access_token: 't', refresh_token: 'r', expires_in: 9999 });
  const cmd = charge(dir, 'commands/restore.js'), oauth = charge(dir, 'src/oauth.js');
  let fini;
  const attente = new Promise(r => { fini = r; });
  const dits = [];
  const i = () => ({
    guild: { id: 'g' }, guildId: 'g', user: { id: 'u' }, options: { getUser: () => null },
    reply: async p => dits.push(texte(p)), deferReply: () => attente, editReply: async () => {},
  });
  const premiere = cmd.execute(i(), { user: { id: 'app' } }, { ownerId: 'u' });
  await cmd.execute(i(), { user: { id: 'app' } }, { ownerId: 'u' });
  assert.match(dits.join(), /déjà en cours/);
  store.remove('1');
  fini();
  await premiere;
  store.remove('1');
  assert.ok(oauth.explainError(0, 'invalid_grant').includes('expirée'));
});

test('Shield : deux clics sur le blocage ne bloquent pas et rouvrent pas en même temps', async () => {
  const dir = copieBot('Shield'), lockdown = charge(dir, 'src/utils/lockdown.js');
  let fini, edits = 0;
  const attente = new Promise(r => { fini = r; });
  const salon = { id: 'c', isTextBased: () => true, permissionOverwrites: { cache: new Map(), edit: async () => { edits++; await attente; } } };
  const guild = { id: 'g', channels: { cache: new Map([['c', salon]]) } };
  const premier = lockdown.run(guild, true, 'moi');
  assert.match(await lockdown.run(guild, false, 'moi'), /attends/);
  fini();
  await premier;
  assert.strictEqual(edits, 1);
  assert.ok(lockdown.active('g'));
});

test('Shield : la vérification ne donne pas un rôle devenu modérateur, les mots interdits restent cachés', async () => {
  const dir = copieBot('Shield'), captcha = charge(dir, 'src/utils/captcha.js'), db = charge(dir, 'src/utils/db.js');
  db.guild('g').captcha = { role: 'r', channel: 'c' };
  const roles = new Map(), dits = [];
  let donne = 0;
  const guild = { id: 'g', roles: { cache: new Map([['r', { permissions: { any: () => true } }]]) } };
  const base = { guild, user: { id: 'u' }, member: { roles: { cache: roles, add: async () => donne++ } }, reply: async p => dits.push(texte(p)) };
  let code;
  const aleatoire = require('node:crypto'), vrai = aleatoire.randomInt;
  aleatoire.randomInt = () => 0;
  try { await captcha.handle({ ...base, reply: async () => {} }, ['go']); } finally { aleatoire.randomInt = vrai; }
  code = 'AAAAA';
  await captcha.handle({ ...base, fields: { getTextInputValue: () => code } }, ['code']);
  assert.strictEqual(donne, 0);
  assert.match(dits.join(), /modération/);

  const panel = charge(dir, 'src/commands/panel.js'), mots = charge(dir, 'src/utils/mots.js');
  mots.add('g', Array.from({ length: 150 }, (_, n) => `interdit-numero-${n}-xxxxxxxxxxxxxxxxxx`).join(','));
  const vue = texte(panel.SECTIONS.mots.view(guild, 'u'));
  assert.strictEqual((vue.match(/\|\|/g) || []).length % 2, 0);
  assert.match(vue, /et \d+ autres/);
  assert.ok(panel.SECTIONS.logs.owner);
});
