// Le bot Games : parties, réponses, bonus, rythme, points, questions du serveur, contenu et limites de Discord.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT, copieBot, copieManager, texte } = require('./outils');
const { Collection, PermissionsBitField } = require('discord.js');

const GID = '100000000000000001', SALON = '200000000000000001', ROLE = '300000000000000001';
const LEA = '400000000000000001', NOX = '400000000000000002';

function monde() {
  const dir = copieBot('Games'), charge = f => require(path.join(dir, f));
  for (const f of fs.readdirSync(path.join(dir, 'commands'))) charge(`commands/${f}`);
  const run = charge('src/cmds.js'), partie = charge('src/partie.js'), reglages = charge('src/reglages.js'), points = charge('src/points.js');
  const envois = [], donnes = [];
  const roles = new Collection([[ROLE, { id: ROLE, name: 'Champion', editable: true, managed: false }]]);
  const membre = (id, statut) => ({
    id, displayName: id === LEA ? 'Léa' : 'Nox', permissions: new PermissionsBitField(), displayAvatarURL: () => null,
    presence: statut === undefined ? null : { activities: [{ type: 4, state: statut }] },
    roles: { cache: new Collection(), add: async r => { donnes.push(['+', id, r.id]); }, remove: async r => { donnes.push(['-', id, r.id]); } },
  });
  const guild = { id: GID, name: 'Le Palais', ownerId: '1', roles: { cache: roles }, channels: { cache: new Collection() }, members: { cache: new Collection(), fetch: async () => null } };
  const salon = { id: SALON, guild, name: 'general', send: async p => { envois.push(p); return {}; } };
  guild.channels.cache.set(SALON, salon);
  for (const id of [LEA, NOX]) guild.members.cache.set(id, membre(id));
  const client = { user: { id: '9', displayAvatarURL: () => 'https://x.fr/a.png' }, guilds: { cache: new Collection([[GID, guild]]) }, botOwner: id => id === '1', commands: new Collection() };
  let now = Date.parse('2027-01-06T12:00:00Z'); // un mercredi
  partie.horloge.now = () => now;
  const message = (qui, content, extra) => ({ guild, channel: salon, member: guild.members.cache.get(qui), author: { id: qui }, content, createdTimestamp: now, ...extra });
  const w = {
    dir, charge, run, partie, reglages, points, guild, salon, client, envois, donnes, membre,
    avance: async ms => { now += ms; await partie.tick(client); },
    saute: ms => { now += ms; },
    now: () => now,
    ecrit: (qui, content, extra) => partie.answer(message(qui, content, extra), client),
    // Une commande tapée avec le préfixe ; rend le texte de la réponse.
    dit: async (qui, content) => {
      const avant = envois.length;
      if (qui === '1') guild.members.cache.set('1', membre('1'));
      await run.prefix(message(qui, content), client);
      return envois.slice(avant).map(texte).join('\n');
    },
    dernier: () => texte(envois.at(-1)),
    lance: async jeu => { assert.equal(await partie.start(salon, jeu), null); return partie.parties.get(SALON).q; },
  };
  reglages.set(guild, 'salons', [SALON]);
  return w;
}

// Les limites d'un message : 40 composants, 4000 caractères, 25 choix par menu, identifiants de 100 caractères.
function limites(p, ou) {
  const json = p.components.map(c => (c.toJSON ? c.toJSON() : c));
  let n = 0, chars = 0;
  const lire = c => {
    n++;
    if (c.type === 10) chars += c.content.length;
    if (c.custom_id) assert.ok(c.custom_id.length <= 100, `${ou} : identifiant trop long`);
    if (c.options) assert.ok(c.options.length >= 1 && c.options.length <= 25, `${ou} : menu`);
    for (const x of [...(c.components || []), c.accessory].filter(Boolean)) lire(x);
  };
  json.forEach(lire);
  assert.ok(n <= 40, `${ou} : ${n} composants`);
  assert.ok(chars <= 4000, `${ou} : ${chars} caractères`);
}

test('Games : une partie, de la question à la bonne réponse, avec ses indices', async () => {
  const w = monde();
  w.reglages.set(w.guild, 'mot', '/palais');
  await w.lance('capitales');
  assert.match(w.dernier(), /## Capitales[\s\S]*capitale[\s\S]*\+2 pts · Games · Réponds le plus vite possible/);
  assert.match(await w.dit('1', 'G?jouer'), /déjà en cours/);
  await w.avance(19000);
  assert.equal(w.envois.length, 2, 'pas encore d’indice');
  await w.avance(1500);
  assert.match(w.dernier(), /## Indice 1\/2/);
  await w.avance(20000);
  assert.match(w.dernier(), /## Indice 2\/2/);
  const p = w.partie.parties.get(SALON);
  assert.equal(await w.ecrit(LEA, 'je ne sais pas'), false);
  assert.equal(await w.ecrit(LEA, p.q.r, { author: { id: LEA, bot: true } }), false, 'un bot ne joue pas');
  assert.equal(await w.ecrit(LEA, `  ${p.q.r.toUpperCase()} !`), true);
  assert.match(w.dernier(), new RegExp(`## Bonne réponse ! <@${LEA}>[\\s\\S]*Temps :\\*\\* 40,50 s · \\*\\*\\+2 pts\\*\\* · \\*\\*Total : 2 pts[\\s\\S]*rumeurs disent que /palais`));
  assert.equal(w.partie.parties.size, 0);
  await w.avance(60000);
  assert.doesNotMatch(w.dernier(), /Partie terminée/);
});

test('Games : sans gagnant, la partie se termine et donne la réponse', async () => {
  const w = monde();
  const q = await w.lance('films');
  await w.avance(61000);
  assert.match(w.dernier(), /## Partie terminée[\s\S]*Personne n’a trouvé la bonne réponse à temps\./);
  assert.ok(w.dernier().includes(`**Réponse :** ${q.r}`));
});

test('Games : deux bonnes réponses en même temps, une seule gagne', async () => {
  const w = monde(), q = await w.lance('calcul');
  w.saute(3000);
  const deux = await Promise.all([w.ecrit(LEA, q.r), w.ecrit(NOX, q.r)]);
  assert.deepEqual(deux, [true, false]);
  assert.equal(w.envois.filter(p => /Bonne réponse/.test(texte(p))).length, 1);
  assert.equal(w.points.of(GID, NOX).t, 0);
});

test('Games : comparaison des réponses, petites fautes comprises', () => {
  const w = monde(), { right, norm } = w.charge('src/reponses.js'), jeux = w.charge('src/jeux.js');
  const q = (r, extra) => ({ accept: [norm(r)], ...extra });
  assert.ok(right(q('Le Caire'), 'caire', true));
  assert.ok(right(q('Éléphant'), '  ELEPHANT. ', false));
  assert.ok(right(q('Rubik’s Cube'), "rubik's  cube", false));
  assert.ok(right(q('Copenhague'), 'copenhage', true), 'une lettre oubliée');
  assert.ok(right(q('Copenhague'), 'copenhgaue', true), 'deux lettres inversées');
  assert.ok(!right(q('Copenhague'), 'copenhage', false), 'réglage coupé');
  assert.ok(!right(q('Paris'), 'pari', true), 'trop court');
  assert.ok(!right(q('1789 ans'), '1788 ans', true), 'un nombre est exact');
  assert.ok(!right(q('Zambie', { others: new Set(['gambie']) }), 'gambie', true));
  assert.ok(!right(q('parapluie', { strict: true }), 'parapluis', true));
  const phrase = jeux.BUILD.phrase('L’été, les oiseaux chantent.');
  assert.ok(right(phrase, 'l ete les oiseaux chantent', true));
  assert.ok(!right(phrase, 'l été les oiseaux chante', true));
  assert.ok(!right(phrase, 'été les oiseaux chantent', true), 'tous les mots');
});

test('Games : le statut donne un bonus, la rapidité aussi quand elle est réglée', async () => {
  const w = monde();
  w.reglages.set(w.guild, 'mot', 'palais'); w.reglages.set(w.guild, 'vite', 10);
  w.guild.members.cache.set(LEA, w.membre(LEA, 'viens sur discord.gg/PALAIS'));
  let q = await w.lance('calcul');
  w.saute(2000);
  await w.ecrit(LEA, q.r);
  assert.match(w.dernier(), /\+3 pts\*\* \(\+2 bonus\)[\s\S]*Bonus \/palais :\*\* \+1 pt[\s\S]*rapidité/);
  assert.match(await w.dit(LEA, 'G?bonus'), /Ton statut compte/);
  assert.match(await w.dit(NOX, 'G?bonus'), /Mets \*\*\/palais\*\*/);
  w.client.options = { intents: new (require('discord.js').IntentsBitField)(['Guilds']) };
  assert.match(await w.dit(LEA, 'G?bonus'), /ne voit pas les statuts/);
  assert.match(await w.dit('1', 'G?games'), /Presence Intent/);
});

test('Games : le rythme, le salon mort et les heures de silence', async () => {
  const w = monde();
  w.reglages.set(w.guild, 'min', 5); w.reglages.set(w.guild, 'max', 5); w.reglages.set(w.guild, 'source', 'bot');
  for (const j of Object.keys(w.charge('src/jeux.js').GAMES)) w.reglages.set(w.guild, `j_${j}`, j === 'calcul');
  await w.avance(0);
  await w.avance(6 * 60000);
  assert.equal(w.envois.length, 0, 'personne n’écrit : pas de partie');
  for (let n = 0; n < 5; n++) await w.ecrit(LEA, 'salut');
  await w.avance(1000);
  assert.equal(w.envois.length, 0, 'une seule personne');
  await w.ecrit(NOX, 'coucou');
  await w.avance(1000);
  assert.equal(w.envois.length, 1);
  await w.avance(61000);
  assert.match(w.dernier(), /Partie terminée/);
  w.reglages.set(w.guild, 'messages', 0);
  await w.avance(3.5 * 60000);
  assert.equal(w.partie.parties.size, 0, 'trop tôt');
  w.reglages.set(w.guild, 'silenceDe', '13'); w.reglages.set(w.guild, 'silenceA', '15'); // 13 h à Paris = 12 h UTC
  await w.avance(2 * 60000);
  assert.equal(w.partie.parties.size, 0, 'silence');
  w.reglages.set(w.guild, 'silenceDe', 'non');
  await w.avance(1000);
  assert.equal(w.partie.parties.size, 1);
});

test('Games : un redémarrage au milieu d’une partie l’annule, et le rythme reprend', async () => {
  const w = monde();
  await w.lance('objets');
  w.partie.parties.clear();
  await w.partie.resume(w.client);
  assert.match(w.dernier(), /Partie annulée/);
  const n = w.envois.length;
  await w.partie.resume(w.client);
  assert.equal(w.envois.length, n, 'une seule fois');
});

test('Games : paliers, points donnés et retirés', async () => {
  const w = monde();
  w.points.get(GID).paliers = [{ role: ROLE, pts: 10 }];
  assert.match(await w.dit('1', `G?donnerpoints <@${LEA}> 12`), /Total : 12 pts/);
  assert.deepEqual(w.donnes, [['+', LEA, ROLE]]);
  w.guild.members.cache.get(LEA).roles.cache.set(ROLE, {});
  assert.match(await w.dit('1', `G?retirerpoints <@${LEA}> 50`), /Total : 0 pt/);
  assert.deepEqual(w.donnes.at(-1), ['-', LEA, ROLE]);
  assert.match(await w.dit(NOX, `G?donnerpoints <@${NOX}> 5`), /réservée/);
  w.guild.roles.cache.get(ROLE).editable = false;
  assert.match(await w.dit('1', 'G?games'), /Je ne peux pas donner/);
});

test('Games : la semaine change, podium, rôle du premier et remise à zéro', async () => {
  const w = monde(), { points, guild } = w;
  w.reglages.set(guild, 'topRole', ROLE); w.reglages.set(guild, 'annonce', true); w.reglages.set(guild, 'remise', true); w.reglages.set(guild, 'on', false);
  guild.members.fetch = async id => guild.members.cache.get(id);
  await w.avance(0);
  points.add(GID, LEA, 7, w.now()); points.add(GID, NOX, 3, w.now());
  assert.equal(points.board(GID, 'semaine', w.now())[0][0], LEA);
  await w.avance(6 * 86400000);
  assert.match(w.dernier(), new RegExp(`Podium de la semaine[\\s\\S]*1\\.\\*\\* <@${LEA}> : 7 pts`));
  assert.deepEqual(w.donnes, [['+', LEA, ROLE]]);
  assert.deepEqual(points.board(GID, 'total', w.now()), []);
  assert.deepEqual(points.board(GID, 'semaine', w.now()), []);
  assert.equal(w.envois.length, 1);
  await w.avance(1000);
  assert.equal(w.envois.length, 1, 'annoncé une seule fois');
});

test('Games : les questions du serveur, et pas deux fois la même avant la fin du tour', async () => {
  const w = monde(), questions = w.charge('src/questions.js'), jeux = w.charge('src/jeux.js');
  assert.match(questions.save(GID, { q: 'Qui ?', r: '' }), /au moins/);
  assert.match(questions.save(GID, { q: 'Notre mascotte ?', r: 'Pistache', i1: 'C’est Pistache' }), /indice/);
  for (const [q, r] of [['Notre mascotte ?', 'Pistache'], ['Notre couleur ?', 'Violet']]) assert.equal(questions.save(GID, { q, r, a: 'pista ; le chat' }), null);
  w.reglages.set(w.guild, 'source', 'miennes');
  const vues = [];
  for (let n = 0; n < 2; n++) {
    const q = await w.lance();
    vues.push(q.r);
    assert.equal(await w.ecrit(LEA, 'le chat'), true);
  }
  assert.deepEqual(vues.sort(), ['Pistache', 'Violet']);
  const [a] = questions.list(GID);
  assert.equal(questions.save(GID, { q: 'Nouvelle ?', r: 'Oui' }, a.id), null);
  assert.equal(questions.list(GID)[0].q, 'Nouvelle ?');
  questions.remove(GID, a.id);
  assert.equal(questions.list(GID).length, 1);
  // Le tour complet d'une catégorie du bot.
  const g = w.reglages.get(GID), total = require(path.join(w.dir, 'assets/objets.json')).length, sorties = new Set();
  for (let n = 0; n < total; n++) sorties.add(jeux.draw(GID, g, [], 'objets').texte);
  assert.equal(sorties.size, total);
});

test('Games : une commande renommée, et /jouer ouvert à tous avec une attente', async () => {
  const w = monde(), noms = w.charge('src/noms.js');
  assert.match(await w.dit(LEA, 'G?jouer'), /Seule l’équipe/);
  assert.equal(noms.set('jouer', 'quiz'), null);
  w.reglages.set(w.guild, 'ouvert', true);
  await w.dit(LEA, 'G?quiz drapeaux');
  assert.match(w.dernier(), /## Drapeaux/);
  await w.partie.stop(w.salon);
  assert.match(await w.dit(LEA, 'G?quiz'), /Attends encore/);
  assert.match(await w.dit('1', 'G?games'), /État des parties/);
});

test('Games : tous les écrans tiennent dans les limites de Discord', async () => {
  const w = monde(), questions = w.charge('src/questions.js'), { reglages, guild, client, envois } = w;
  for (let n = 0; n < 30; n++) questions.save(GID, { q: `Question numéro ${n} ${'x'.repeat(180)}`, r: 'r'.repeat(90) });
  w.points.get(GID).paliers = Array.from({ length: 15 }, (_, n) => ({ role: `30000000000000${1000 + n}`, pts: n + 1 }));
  for (let n = 0; n < 25; n++) w.points.add(GID, `5000000000000000${10 + n}`, n + 1, w.now());
  for (const c of ['help', 'config', 'noms', 'games', 'questions', 'paliers', 'zero', 'points', 'classement']) {
    await w.dit('1', `G?${c}`);
    limites(envois.at(-1), c);
  }
  for (const s of w.charge('src/schema.js')) {
    limites(reglages.part(guild, '1', s.id), s.id);
    for (const f of s.fields) limites(reglages.part(guild, '1', s.id, f.key), f.key);
    assert.ok(s.fields.length <= 10, `${s.id} : 10 champs au plus`);
  }
  // Les boutons : ajouter une question par le formulaire, et changer de page du classement.
  const recus = [];
  const clic = (customId, extra) => w.run.interaction({ guild, client, customId, user: { id: '1' }, member: w.membre('1'), update: async p => recus.push(p), reply: async p => recus.push(p), showModal: async m => recus.push(m.toJSON()), deferUpdate: async () => {}, editReply: async p => recus.push(p), ...extra });
  await clic('q:add:1:0');
  assert.equal(recus.at(-1).components.length, 5);
  await clic('q:form:1:0:', { fields: { getTextInputValue: k => ({ q: 'Et ça ?', r: 'oui' })[k] || '' } });
  assert.match(texte(recus.at(-1)), /31 questions[\s\S]*Question enregistrée/);
  await clic('q:pick:1:0', { values: [questions.list(GID)[0].id] });
  limites(recus.at(-1), 'une question');
  await clic('top:go:1:total:1');
  limites(recus.at(-1), 'page 2');
  assert.equal(recus.at(-1).files.length, 1);
  await clic('zero:oui:2');
  assert.equal(w.points.board(GID, 'total', w.now()).length, 25, 'le panneau d’une autre personne');
});

test('Games : chaque jeu fait sa question, ses images et ses indices', async () => {
  const w = monde(), jeux = w.charge('src/jeux.js'), { right } = w.charge('src/reponses.js');
  for (const id of Object.keys(jeux.GAMES)) {
    const q = await w.lance(id);
    assert.ok(right(q, q.r, true), `${id} : la réponse est refusée`);
    assert.equal(Boolean(q.mot), ['lettres', 'phrase', 'envers', 'trous'].includes(id));
    if (q.mot) assert.equal(w.envois.at(-1).files[0].attachment.subarray(1, 4).toString(), 'PNG');
    limites(w.envois.at(-1), id);
    await w.partie.stop(w.salon);
  }
});

test('Games : les mots mélangés, à l’envers et à trous', () => {
  const w = monde(), jeux = w.charge('src/jeux.js'), { norm } = w.charge('src/reponses.js');
  for (const mot of jeux.listOf('lettres')) {
    const m = jeux.BUILD.lettres(mot), t = jeux.BUILD.trous(mot);
    assert.notEqual(m.mot, jeux.plain(mot), mot);
    assert.ok(m.accept.includes(norm(mot)), mot);
    assert.ok(t.mot.includes('_') && t.accept.includes(norm(mot)), mot);
    for (const h of [...m.indices, ...t.indices]) assert.ok(!norm(h).includes(norm(mot)), `${mot} : ${h}`);
  }
  for (const mot of jeux.listOf('envers')) assert.notEqual(jeux.BUILD.envers(mot).mot, jeux.plain(mot), mot);
});

test('Games : tout le contenu est complet, sans doublon, et aucun indice ne donne la réponse', () => {
  const w = monde(), jeux = w.charge('src/jeux.js'), { words, norm } = w.charge('src/reponses.js');
  const MIN = { mots: 200, phrases: 80, capitales: 120, drapeaux: 120, films: 80, jeuxvideo: 80, objets: 100, culture: 150 };
  for (const [nom, min] of Object.entries(MIN)) {
    const list = require(path.join(w.dir, `assets/${nom}.json`));
    assert.ok(list.length >= min, `${nom} : ${list.length}`);
    const cle = x => (typeof x === 'string' ? x : nom === 'capitales' ? x[3] : nom === 'drapeaux' ? x[0] : x[0]);
    assert.equal(new Set(list.map(x => words(cle(x)))).size, list.length, `${nom} : doublon`);
    if (typeof list[0] === 'string') { assert.ok(list.every(x => x.trim()), nom); continue; }
    for (const x of list) {
      const q = jeux.BUILD[nom](x);
      assert.ok(q.r && q.accept.length && q.texte, `${nom} : ${x[1]}`);
      assert.ok(x.every((v, i) => (nom === 'capitales' || nom === 'drapeaux' || nom === 'culture' ? i > 1 || v : i === 2 || v)), `${nom} : champ vide, ${x[1]}`);
      for (const h of q.indices) for (const a of q.accept) assert.ok(a.length < 3 || !norm(h).includes(a), `${nom} : « ${h} » donne « ${q.r} »`);
      for (const a of [x[1], ...String(x[2] || '').split(';')]) if (words(a).length > 2) assert.ok(!` ${words(q.texte)} `.includes(` ${words(a)} `), `${nom} : la question donne « ${a} »`);
    }
  }
});

test('Games : les réglages et les questions depuis le site', async () => {
  const dir = copieManager(), bot = copieBot('Games', {}, dir), sub = { id: 1, product: 'Games', name: 'Games', ownerId: '1' };
  const site = require(path.join(dir, 'utils/botsettings.js')), runner = require(path.join(dir, 'utils/runner.js'));
  const guild = {
    id: GID, name: 'Le Palais', members: { me: null }, emojis: { cache: new Collection() },
    roles: { cache: new Collection([[ROLE, { id: ROLE, name: 'Champion', position: 1, managed: false }]]) },
    channels: { cache: new Collection([[SALON, { id: SALON, name: 'general', type: 0, rawPosition: 0 }]]) },
  };
  runner.dirOf = () => bot;
  runner.get = () => ({ user: { username: 'Games' }, guilds: { cache: new Collection([[GID, guild]]) } });
  const avant = site.getGuildSettings(sub, runner, GID);
  assert.ok(avant.sections.some(s => s.id === 'parties') && avant.sections.some(s => s.id === 'questions'));
  await site.applyGuildSettings(sub, runner, GID, { values: { salons: [SALON], min: 3, j_calcul: false, mot: 'palais', questions: [{ q: 'Notre mascotte ?', r: 'Pistache', a: 'pista', i1: '', i2: '' }] } });
  const reg = require(path.join(bot, 'src/reglages.js')).get(GID);
  assert.deepEqual([reg.salons, reg.min, reg.j_calcul, reg.mot], [[SALON], 3, false, 'palais']);
  assert.equal(require(path.join(bot, 'src/questions.js')).list(GID)[0].r, 'Pistache');
  await assert.rejects(site.applyGuildSettings(sub, runner, GID, { values: { min: 0 } }), /minimum/);
  await assert.rejects(site.applyGuildSettings(sub, runner, GID, { values: { questions: [{ q: 'Vide ?', r: '' }] } }), /Réponse/);
});

test('Games : l’image de fond ne vient que de Discord', async () => {
  const w = monde(), image = w.charge('src/image.js');
  assert.equal(image.allowed('https://exemple.fr/a.png'), null);
  assert.equal(image.allowed('http://cdn.discordapp.com/a.png'), null);
  assert.ok(image.allowed('https://cdn.discordapp.com/attachments/1/2/a.png'));
  assert.match(await image.keep(GID, 'https://127.0.0.1/a.png'), /doit venir de Discord/);
});
