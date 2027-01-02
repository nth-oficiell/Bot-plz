// Les panneaux de réglage refaits : tailles acceptées par Discord, et ce qu'un choix enregistre.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection } = require('discord.js');
const { copieBot, texte } = require('./outils');

const charge = (dir, f) => require(path.join(dir, f));
const BOTS = ['Gestion', 'Gestion publique', 'Gestion V4'];
const ID = '100000000000000000';

// Refusé par Discord au-delà de 40 composants, 5 boutons par rangée ou 4000 caractères.
function valide(payload, nom) {
  let n = 0, chars = 0;
  const lire = c => {
    n++;
    if (c.type === 10) chars += c.content.length;
    if (c.type === 1) assert.ok(c.components.length <= 5, nom);
    for (const x of [...(c.components || []), c.accessory].filter(Boolean)) lire(x);
  };
  for (const c of payload.components) lire(c.toJSON ? c.toJSON() : c);
  assert.ok(n <= 40 && chars <= 4000, `${nom} : ${n} composants, ${chars} caractères`);
  return texte(payload);
}

function monde() {
  const salons = new Collection(Array.from({ length: 12 }, (_, k) => [String(200000000000000000n + BigInt(k)), { id: String(200000000000000000n + BigInt(k)), name: `salon-${k}`, manageable: true }]));
  const roles = new Collection([['300000000000000000', { id: '300000000000000000', name: 'Staff', position: 2, editable: true, managed: false }]]);
  const guild = { id: ID, name: 'Nova', features: [], channels: { cache: salons }, roles: { cache: roles }, members: { cache: new Collection() } };
  const clic = async (onInteraction, customId, { values = [], menu } = {}) => {
    let out;
    const i = { customId, values, guild, guildId: ID, user: { id: '1' }, member: { id: '1' }, client: {}, isButton: () => !menu && !values.length,
      isStringSelectMenu: () => menu === 'texte', isChannelSelectMenu: () => false, isRoleSelectMenu: () => false, isModalSubmit: () => false,
      update: async p => { out = p; }, reply: async p => { out = p; }, followUp: async () => {} };
    await onInteraction(i);
    return out;
  };
  return { guild, salons, clic };
}

for (const nom of BOTS) {
  test(`${nom} : vocaux temporaires, arrivées et prison tiennent dans un message et enregistrent les choix`, async () => {
    const dir = copieBot(nom), M = f => charge(dir, `src/${f}.js`), { guild, salons, clic } = monde(), [a, b] = [...salons.keys()];

    const tv = M('tempvoice'), choisir = (id, values) => clic(tv.onInteraction, `tv_s_${id}:1`, { values, menu: 'texte' });
    assert.match(valide(tv.renderSettings(guild, '1'), nom), /Vocaux temporaires.*\*à choisir\*.*\[Tout créer pour moi\]/s);
    Object.assign(tv.state(ID), { sourceId: a, categoryId: b, backupCategoryId: b, required: ['300000000000000000'] });
    for (const page of ['main', 'roles', 'cmds']) valide(tv.renderSettings(guild, '1', page), nom);
    await choisir('on', ['panel', 'hidden']);
    assert.deepEqual(['anywhere', 'panel', 'creatorMove', 'hidden'].map(k => tv.state(ID)[k]), [false, true, false, true]);
    await choisir('cmdon', ['rename']);
    assert.ok(!tv.state(ID).disabled.includes('rename') && tv.state(ID).disabled.includes('close'));
    const fiche = tv.renderPanel({ id: a, guild, userLimit: 0 }, { id: '1' });
    valide(fiche, nom);
    assert.equal(fiche.components[0].toJSON().components.at(-1).components[0].options.length, 1, 'le menu ne propose que ce qui est allumé');

    const prison = M('prison');
    assert.match(valide(prison.render(guild, '1'), nom), /## Prison.*\*à choisir\*/s);
    await clic(prison.onInteraction, 'pr_on:1', { values: ['enabled'], menu: 'texte' });
    assert.deepEqual([M('store').get(ID, 'prison').enabled, M('store').get(ID, 'prison').dmEnabled], [true, false]);

    const js = M('joinsettings');
    let envoye;
    M('store').set(ID, 'join', { enabled: false, channelId: a, msg: { type: 'normal', content: 'Bienvenue (user.mention) '.repeat(20) } });
    await js.openInteraction({ guild, user: { id: '1' }, reply: async p => { envoye = p; }, fetchReply: async () => ({ id: 'p' }) });
    assert.match(valide(envoye, nom), /Dans le serveur.*« Bienvenue.*… ».*désactivé.*\[Activer\].*En message privé.*\*à écrire\*.*\[Enregistrer\]/s);
    let apres;
    await js.onInteraction({ customId: 'jst_tsrv', message: { id: 'p' }, guild, user: { id: '1' }, isStringSelectMenu: () => false, isChannelSelectMenu: () => false, isButton: () => true, isModalSubmit: () => false, update: async p => { apres = p; } });
    assert.match(valide(apres, nom), /\[Désactiver\]/);
    assert.equal(M('store').get(ID, 'join').enabled, true);
  });
}

for (const nom of ['Gestion', 'Gestion V4']) {
  test(`${nom} : compteurs, choisir un compteur ne le supprime plus`, async () => {
    const dir = copieBot(nom), M = f => charge(dir, `src/${f}.js`), { guild, salons, clic } = monde(), cpt = M('compteur'), store = M('store');
    assert.match(valide(cpt.render(guild), nom), /\*aucun compteur\*/);
    store.set(ID, 'compteurs', { list: [...salons.keys()].slice(0, 10).map(channelId => ({ channelId, text: 'Membres : (guild.members) '.repeat(3) })) });
    valide(cpt.render(guild), nom);
    const [a] = salons.keys(), admin = i => cpt.onInteraction(Object.assign(i, { memberPermissions: { has: () => true } }));
    if (nom === 'Gestion V4') guild.ownerId = '1';
    assert.match(valide(await clic(admin, 'cpt_pick', { values: [a], menu: 'texte' }), nom), /\[Modifier\].*\[Supprimer\]/s);
    assert.equal(store.get(ID, 'compteurs').list.length, 10);
    assert.ok(valide(await clic(admin, 'cpt_vars'), nom).split('\n').filter(Boolean).filter(l => !l.startsWith('[') && !l.startsWith('## ')).length <= 15);
    await clic(admin, `cpt_del:${a}`);
    assert.equal(store.get(ID, 'compteurs').list.length, 9);
  });
}

for (const nom of ['Gestion', 'Gestion publique']) {
  test(`${nom} : quota, panneaux du serveur, raid et bump restent réglables`, async () => {
    const dir = copieBot(nom), M = f => charge(dir, `src/${f}.js`), { guild, clic } = monde();
    const admin = f => i => f(Object.assign(i, { memberPermissions: { has: () => true } }));
    const quota = M('quota'), qt = (id, values) => clic(admin(quota.onInteraction), id, { values, menu: values && 'texte' });
    for (const page of ['home', 'roles', 'session', 'count', 'joker', 'integ', 'salons', 'msgs']) valide(await qt('qt_nav', [page]), `${nom} ${page}`);
    await qt('qt_sw_session', ['demote']);
    assert.deepEqual(['rankup', 'demote', 'dmResults'].map(k => M('store').get(ID, 'quota')[k]), [false, true, false]);

    guild.client = { guilds: { cache: new Collection() }, emojis: { cache: new Collection() } };
    const P = M('panneaux'), pnx = (id, values) => clic(admin(P.onInteraction), id, { values });
    const menus = p => JSON.stringify(p.components[0].toJSON()).match(/"type":[3568],/g).length;
    for (const k of Object.keys(P.KINDS)) {
      const accueil = await pnx('pnx_go', [k]);
      valide(accueil, k);
      assert.equal(menus(accueil), 2, `${k} : l’accueil ne propose que les parties et les autres panneaux`);
      const parties = accueil.components[0].toJSON().components.find(c => c.components?.[0]?.custom_id === `pnx_part:${k}`).components[0].options;
      for (const p of parties) assert.match(valide(await pnx(`pnx_part:${k}`, [p.value]), `${k} ${p.value}`), /\[Retour\]/);
    }
    // Après un réglage, on reste sur sa partie.
    assert.match(texte(await clic(admin(M('recrutement').onInteraction), 'rec_open')), /Recrutement staff.*Candidatures :\*\* fermées.*\[Ouvrir\]/s);
    assert.match(texte(await clic(admin(M('appel').onInteraction), 'ap_dm')), /MP au moment du ban :\*\* activé.*\[Désactiver\]/s);
    assert.match(texte(await clic(admin(M('roleperso').onInteraction), 'rp_s_friends', { values: ['10'] })), /Boosts et partage.*Amis par rôle :\*\* 10/s);

    await clic(admin(M('staff').onInteraction), 'st_rtoggle');
    assert.equal(M('store').get(ID, 'softraid').on, true);
    assert.match(valide(await clic(admin(M('communaute').onInteraction), 'cm_bp_toggle'), nom), /activé.*\[Désactiver\]/s);
  });
}

for (const nom of ['Gestion', 'Gestion publique', 'Coin']) {
  test(`${nom} : le profil du bot se règle avec des menus`, async () => {
    const dir = copieBot(nom), M = f => charge(dir, `src/${f}.js`);
    const client = { token: 'faux', ws: {}, db: {}, user: { username: 'Nova', displayAvatarURL: () => 'https://exemple.fr/a.png', setPresence: p => { client.presence = p; } }, application: {} };
    if (nom !== 'Coin') M('owners').isOwner = () => true;
    const profil = nom === 'Coin' ? M('profile') : M('owner');
    let out;
    const i = { client, customId: 'ow_bc:presence', values: ['dnd'], user: { id: '1' }, member: { permissions: { has: () => true } }, update: async p => { out = p; } };
    await (nom === 'Coin' ? profil.handleInteraction(i, client) : profil.onInteraction(i));
    assert.equal(client.presence.status, 'dnd');
    assert.match(valide(out, nom), /Profil du bot.*\*\*Nom\*\*.*\[Modifier\].*\*à remplir\*.*Présence.*Activité/s);
  });
}

for (const nom of [...BOTS, 'Coin']) {
  test(`${nom} : le créateur de containers a un menu « Ajouter » et des boutons clairs`, () => {
    const c = charge(copieBot(nom), 'src/container.js');
    const vue = valide(c.renderBuilder(c.newState('1')), nom);
    assert.match(vue, /Aperçu vide/);
    assert.match(vue, /\[Envoyer\].*\[Retirer le dernier\].*\[Tout vider\]/s);
  });
}

const GEST = ['Gestion', 'Gestion publique'];
const ADMIN = { has: () => true };

for (const nom of GEST) {
  test(`${nom} : l’aide dit « Accueil », les emojis ne sont plus écrits dans les variables et les fiches d’infos ne se répètent pas`, async () => {
    const dir = copieBot(nom), M = f => charge(dir, `src/${f}.js`), C = M('container');
    assert.doesNotMatch(texte(C.renderHelp('1', 'home', { client: { user: { id: '1' } } })) + JSON.stringify(C.renderHelp('1', 'home', {}).components.map(c => c.toJSON())), /"Home"/);
    assert.doesNotMatch(JSON.stringify(M('variables').CATEGORIES), /\p{Extended_Pictographic}/u);
    const vide = Object.assign(new Collection(), {}), guild = { id: ID, name: 'Nova', ownerId: '1', memberCount: 5, createdTimestamp: 0, premiumTier: 0, channels: { cache: vide }, roles: { cache: vide }, emojis: { cache: vide } };
    const defs = require(path.join(dir, 'src/slash/catalog-info.js'));
    let out;
    const i = { guild, options: { getRole: () => ({ id: '2', name: 'Staff', members: vide, position: 1, hexColor: '#000000', createdTimestamp: 0 }) }, reply: async p => { out = p; } };
    for (const cmd of ['serverinfo', 'roleinfo']) {
      await defs[cmd].execute(i);
      assert.doesNotMatch(texte(out), /\*\*Membres\*\*\n/, cmd);
    }
  });

  test(`${nom} : un bouton que plus personne n’écoute reçoit une phrase claire`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const C = charge(copieBot(nom), 'src/container.js');
    const clic = async (customId, deja) => {
      let dit = null;
      await C.onInteraction({ customId, replied: false, deferred: false, isMessageComponent: () => true, isButton: () => true, isStringSelectMenu: () => false,
        user: { id: '9' }, reply: async p => { dit = texte(p); } , ...(deja ? { replied: true } : {}) });
      t.mock.timers.tick(2500);
      return dit;
    };
    assert.match(await clic('lg_role'), /n’est plus actif/);
    assert.equal(await clic('wed_yes', true), null, 'une partie qui répond n’est pas doublée');
  });

  test(`${nom} : vocaux, le bot accuse réception avant d’agir et le menu reste utilisable`, async () => {
    const dir = copieBot(nom), tv = charge(dir, 'src/tempvoice.js'), fait = [];
    const pause = async x => { fait.push(x); };
    const membre = { id: '5', user: { bot: false }, voice: { setMute: () => pause('micro') } };
    const salon = { id: '7', members: new Collection([['5', membre]]), userLimit: 0, setName: () => pause('nom'), permissionOverwrites: { cache: new Collection() } };
    const guild = { id: ID, channels: { cache: new Collection([['7', salon]]) }, members: { cache: new Collection(), fetch: async () => null }, roles: { cache: new Collection() } };
    salon.guild = guild;
    tv.state(ID).channels['7'] = { ownerId: '1' };
    const i = (customId, plus) => ({ customId, guild, user: { id: '1' }, member: { id: '1' }, values: [], isModalSubmit: () => false,
      async deferUpdate() { this.deferred = true; await pause('accusé'); }, async deferReply() { this.deferred = true; await pause('accusé'); }, update: () => pause('update'), reply: () => pause('reply'),
      editReply: () => pause('edit'), followUp: () => pause('suite'), showModal: () => pause('formulaire'), ...plus });
    await tv.onInteraction(i('tv_p_menu:7', { values: ['muteall'] }));
    assert.deepEqual(fait, ['accusé', 'micro', 'edit', 'suite']);
    fait.length = 0;
    await tv.onInteraction(i('tv_m_rename:7', { fields: { getTextInputValue: () => 'Repos' }, isFromMessage: () => true }));
    assert.deepEqual(fait, ['accusé', 'nom', 'edit', 'suite']);
    fait.length = 0;
    await tv.onInteraction(i('tv_p_menu:7', { values: ['rename'], message: { edit: () => pause('menu remis') } }));
    assert.deepEqual(fait, ['formulaire', 'menu remis']);
  });
}

test('Gestion : +helptype se règle avec un menu, l’ancien bouton répond encore', async () => {
  const dir = copieBot('Gestion'), M = f => charge(dir, `src/${f}.js`), owner = M('owner'), cfg = M('globalcfg');
  M('owners').list = () => ['1'];
  let out;
  const clic = (values) => owner.onInteraction({ customId: 'ow_ht:type', values, user: { id: '1' }, update: async p => { out = p; }, reply: async p => { out = p; } });
  await clic(['bouton']);
  assert.equal(cfg.get().helpType, 'bouton');
  await clic(['bouton']);
  assert.equal(cfg.get().helpType, 'bouton');
  assert.match(texte(out), /Réglages de l’aide/);
  await clic(undefined);
  assert.equal(cfg.get().helpType, 'menu');
});

test('Gestion publique : le bouton « Quitter ce serveur » reçu en MP marche', async () => {
  const dir = copieBot('Gestion publique'), owner = charge(dir, 'src/owner.js');
  let parti = false, dit;
  await owner.onInteraction({ customId: `ow_gleave:${ID}`, user: { id: '1' }, guild: null, member: null,
    client: { guilds: { cache: new Map([[ID, { name: 'Nova', leave: async () => { parti = true; } }]]) } }, reply: async p => { dit = texte(p); } });
  assert.ok(parti, dit);
});

test('Gestion : modmail, un seul menu pour ce qui est allumé, et les réglages sont enregistrés', async () => {
  const { GatewayIntentBits, IntentsBitField, Partials } = require('discord.js');
  const dir = copieBot('Gestion'), modmail = charge(dir, 'src/modmail.js');
  charge(dir, 'src/owners.js').list = () => ['1'];
  const { guild } = monde();
  guild.client = { options: { intents: new IntentsBitField(GatewayIntentBits.DirectMessages), partials: [Partials.Channel] }, guilds: { cache: new Collection([[ID, guild]]) } };
  let out;
  const clic = async (customId, values = []) => { await modmail.onInteraction({ customId, values, guild, client: guild.client, user: { id: '1' }, member: { id: '1' }, update: async p => { out = p; }, reply: async p => { out = p; } }); return out; };
  await clic('mm_source:1', [ID]);
  valide(out, 'principal');
  await clic('mm_on:1', ['anon', 'noCmd']);
  assert.match(valide(out, 'principal'), /Catégorie des salons.*Ce qui est allumé.*\[Rôles\]/s);
  const coche = out.components[0].toJSON().components.flatMap(c => c.components || []).find(c => c.custom_id === 'mm_on:1').options.filter(o => o.default).map(o => o.value);
  assert.deepEqual(coche, ['anon', 'noCmd']);
  valide(await clic('mm_view:roles:1'), 'rôles');
  await clic('mm_toggle:enabled:1');
  assert.match(texte(out), /Modmail/);
});
