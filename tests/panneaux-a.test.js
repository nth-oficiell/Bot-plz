// Les panneaux tickets, rôles, soutien et salon piège : fiches vides et pleines, sous les limites, et un choix bien enregistré.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection, PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const { copieBot, texte } = require('./outils');

const BOTS = ['Gestion', 'Gestion publique', 'Gestion V4'];
const AVEC_ROLES = ['Gestion', 'Gestion publique'];
const charge = (dir, f) => require(path.join(dir, f));
const compte = c => 1 + [...(c.components || []), c.accessory].filter(Boolean).reduce((n, x) => n + compte(x), 0);
function verifie(p, nom) {
  const json = p.components.map(c => c.toJSON());
  const n = json.reduce((a, c) => a + compte(c), 0);
  assert.ok(n <= 40, `${nom} : ${n} composants`);
  return texte(p);
}
const serveur = () => {
  const ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}0000000000000000${i}`);
  const role = id => ({ id, name: `r${id.slice(-1)}`, guild: { id: 'g' }, managed: false, editable: true, position: 1, permissions: { any: () => false } });
  return {
    id: 'g', ownerId: '1',
    roles: { cache: new Collection(ids('2', 5).map(id => [id, role(id)])) },
    channels: { cache: new Collection(ids('3', 3).map(id => [id, { id, isTextBased: () => true }])) },
    members: { me: { permissions: { has: () => false } }, cache: new Collection() },
    client: { ws: { destroyed: true } },
  };
};
const membre = { permissions: { has: () => true }, roles: { highest: { position: 99 }, cache: new Collection() } };
// Un clic (ou un choix quand `values` est donné) sur la fiche ouverte par la personne 1.
async function clic(m, handler, guild, customId, values) {
  const vu = { fiche: null, modal: null, refus: null };
  const i = {
    customId, values, guild, member: membre, user: { id: '1' }, message: { id: 'panneau' },
    isButton: () => !values, isModalSubmit: () => false, isStringSelectMenu: () => !!values, isChannelSelectMenu: () => false, isRoleSelectMenu: () => false, isMessageComponent: () => true,
    update: async p => { vu.fiche = p; }, reply: async p => { vu.refus = p; }, showModal: async x => { vu.modal = x; },
  };
  await m[handler](i);
  return vu;
}

test('tickets : accueil, fonctionnement et type de ticket tiennent dans un message et enregistrent les choix', async () => {
  for (const bot of BOTS) {
    const dir = copieBot(bot);
    const T = charge(dir, 'src/ticketdata.js'), tk = charge(dir, 'src/tickets.js'), guild = serveur();
    let sent;
    await tk.open({ guild, author: { id: '1' }, channel: { send: async p => { sent = p; return { id: 'panneau' }; } } });
    assert.match(verifie(sent, bot), /Tickets[^]*Types de ticket \(0\)/);
    const d = T.get('g');
    d.options = Array.from({ length: bot === 'Gestion publique' ? T.LIMITS.options : 25 }, () => ({ ...T.newOption(), motifs: ['Achat', 'Autre'], openMessage: 'x'.repeat(1000) }));
    d.panel.requiredRoles = ['200000000000000000', 'rôle supprimé'];
    d.panel.mode = 'container';
    const va = (a, v) => clic(tk, 'onInteraction', guild, `tkb_${a}:1`, v);
    verifie((await va('type', ['buttons'])).fiche, bot);
    assert.equal(d.panel.type, 'buttons');
    if (bot !== 'Gestion publique') {
      await va('claim', ['hide']); assert.equal(d.panel.claimMode, 'hide');
      assert.ok((await va('mode', ['message'])).modal, 'un message à moi : l’ID est demandé');
    }
    verifie((await va('settings')).fiche, bot);
    await va('toggles', ['rating', 'closeButton']);
    assert.deepEqual([d.settings.closeButton, d.settings.claimButton, d.settings.allowLinks], [true, false, false], bot);
    await va('home');
    verifie((await va('opts', [d.options[0].id])).fiche, bot);
    await va('ocolor', ['red']);
    verifie((await va('otab', ['room'])).fiche, bot);
    await va('osave');
    assert.equal(d.options[0].color, 'red');
    // Un bouton d'un ancien panneau réaffiche la fiche au lieu de rester sans réponse.
    assert.ok((await va('claim_off')).fiche, bot);
  }
});

test('rôles par menu et sur une image : règles enregistrées et fiches sous 40 composants', async () => {
  for (const bot of AVEC_ROLES) {
    for (const [nom, pre] of [['rolemenu', 'rmb'], ['msgrole', 'mrb']]) {
      const dir = copieBot(bot);
      const store = charge(dir, 'src/store.js'), m = charge(dir, `src/${nom}.js`), guild = serveur();
      let sent;
      await m.open({ guild, author: { id: '1' }, channel: { send: async p => { sent = p; return { id: 'panneau' }; } } });
      assert.match(verifie(sent, nom), /Rôles proposés \(0\)/);
      const draft = store.get('g', nom, {}).draft;
      draft.options = [...guild.roles.cache.keys()].map((roleId, i) => ({ id: `o${i}`, roleId, text: 'x'.repeat(80), description: '', emoji: null, color: 'grey' }));
      draft.mode = 'message';
      const va = (a, v) => clic(m, 'onInteraction', guild, `${pre}_${a}:1`, v);
      verifie((await va('style', ['give'])).fiche, nom);
      await va('type', ['select']); await va('multi');
      // data() refait l'objet à chaque lecture : on le relit.
      const lu = () => store.get('g', nom, {}).draft;
      assert.deepEqual([lu().style, lu().type, lu().multiple], ['give', 'select', false]);
      verifie((await va('opts', ['o1'])).fiche, nom);
      await va('ocolor', ['green']); await va('osave');
      assert.equal(lu().options[1].color, 'green');
    }
  }
});

test('soutien et salon piège : l’état se lit dans la fiche et le bouton le change', async () => {
  for (const bot of BOTS) {
    const dir = copieBot(bot);
    const store = charge(dir, 'src/store.js'), sou = charge(dir, 'src/soutien.js'), hp = charge(dir, 'src/honeypot.js'), guild = serveur();
    assert.match(verifie(sou.render(guild, '1'), bot), /Statut[^]*désactivé[^]*\[Activer\]/);
    let vu = await clic(sou, 'onInteraction', guild, 'sou_tstatus:1');
    assert.match(verifie(vu.fiche, bot), /Statut[^]*État :\*\* activé[^]*\[Désactiver\]/);
    assert.equal(store.get('g', 'soutien', {}).statusEnabled, true);

    assert.match(verifie(hp.render(guild, '1'), bot), /Salon piège[^]*à choisir[^]*Problème détecté/);
    assert.ok((await clic(hp, 'onInteraction', guild, 'hp_toggle:1')).refus, 'pas de piège sans salon');
    vu = await clic(hp, 'onInteraction', guild, 'hp_sanction:1', ['mute']);
    assert.match(verifie(vu.fiche, bot), /Salon piège/);
    assert.equal(store.get('g', 'honeypot', {}).sanction, 'mute');
  }
});

test('V4 : un vote de suggestion garde ses boutons et compte la voix', async () => {
  const dir = copieBot('Gestion V4');
  const s = charge(dir, 'src/suggestions.js'), guild = { id: '100000000000000000' };
  s.save(guild.id, { enabled: true, channelId: 'c', counter: 1, items: [{ id: 1, userId: 'u', content: 'Un salon photos', status: 'pending', votes: {} }] });
  let vu;
  await s.onInteraction({ customId: `sgt_up:${guild.id}:1`, guild, guildId: guild.id, user: { id: 'v' }, update: async p => { vu = p; } });
  assert.match(verifie(vu, 'suggestion'), /Un salon photos[^]*en attente[^]*\[Pour 1\]\n\[Contre 0\]/);
});

const tout = p => verifie({ components: p.components }, 'fiche');
const ids = (p, out = []) => { const lire = c => { if (c.custom_id) out.push(c); [...(c.components || []), c.accessory].filter(Boolean).forEach(lire); }; p.components.forEach(c => lire(c.toJSON ? c.toJSON() : c)); return out; };

test('tickets : renvoyer le panneau ne supprime jamais le message choisi par le propriétaire', async () => {
  const dir = copieBot('Gestion');
  const T = charge(dir, 'src/ticketdata.js'), tk = charge(dir, 'src/tickets.js'), guild = serveur();
  const salon = guild.channels.cache.first();
  let supprime = false, garde = null;
  const mien = { id: 'mien', author: { id: 'bot' }, flags: { has: () => false }, components: [], delete: async () => { supprime = true; }, edit: async p => { garde = p; return mien; } };
  salon.messages = { fetch: async () => mien };
  salon.send = async () => ({ id: 'neuf' });
  const d = T.get('g');
  d.options = [T.newOption()];
  assert.match(d.options[0].openMessage, /Explique ton problème/);
  Object.assign(d.panel, { channelId: salon.id, mode: 'message', messageId: 'mien' });
  const envoie = async () => {
    let dit;
    await tk.onInteraction({ customId: 'tkb_validate:1', guild, channelId: salon.id, user: { id: '1' }, member: membre, client: { user: { id: 'bot' } }, message: { id: 'p' }, isButton: () => true, deferReply: async () => {}, editReply: async p => { dit = texte(p); }, reply: async p => { dit = texte(p); } });
    return dit;
  };
  assert.match(await envoie(), /Panneau envoyé/);
  d.panel.mode = 'auto';
  assert.match(await envoie(), /Panneau envoyé/);
  assert.equal(supprime, false, 'le message du propriétaire reste');
  assert.deepEqual(garde.components, [], 'seuls les boutons de ticket sont retirés');
  assert.equal(d.panel.sent.messageId, 'neuf');
});

test('tickets : deux fermetures en même temps n’en font qu’une', async () => {
  const dir = copieBot('Gestion');
  const T = charge(dir, 'src/ticketdata.js'), run = charge(dir, 'src/ticketrun.js'), guild = serveur();
  const d = T.get('g');
  d.tickets.c = { userId: '9', optionId: 'x', closed: false };
  const envois = [];
  guild.members.fetch = async () => null;
  const channel = { id: 'c', name: 'ticket', send: async p => { envois.push(texte(p)); }, permissionOverwrites: { edit: async () => {} } };
  guild.channels.cache.set('c', channel);
  const ferme = () => run.onCommand({ guild, channel, member: { ...membre, id: '1' } }, 'close', []);
  await Promise.all([ferme(), ferme()]);
  assert.equal(envois.filter(t => /Ticket fermé/.test(t)).length, 1);
});

test('notes du staff : pages, et la note supprimée est celle qu’on a choisie', async () => {
  const dir = copieBot('Gestion');
  const st = charge(dir, 'src/staff.js'), store = charge(dir, 'src/store.js');
  const notes = store.get('g', 'notes', {});
  notes['9'] = Array.from({ length: 30 }, (_, k) => ({ by: '1', at: 1000 + k, text: `note ${k + 1} ${'x'.repeat(400)}` }));
  let vu;
  const clic = async (customId, values) => { await st.onInteraction({ customId, values, guildId: 'g', memberPermissions: { has: () => true }, update: async p => { vu = p; } }); return tout(vu); };
  assert.match(await clic('st_npage:9:0'), /note 30[^]*Page 1 sur 3/);
  assert.match(await clic('st_npage:9:2'), /note 1 /);
  const choix = ids(vu).find(c => c.custom_id === 'st_ndel:9').options.find(o => o.label.startsWith('note 5 '));
  notes['9'].splice(0, 1); // un collègue supprime la première entre-temps
  await clic('st_ndel:9', [choix.value]);
  assert.ok(!notes['9'].some(n => n.text.startsWith('note 5 ')));
  assert.equal(notes['9'].length, 28);
});

test('sanctions : un débannissement refusé est dit, et le ban temporaire reste programmé', async () => {
  const dir = copieBot('Gestion');
  const st = charge(dir, 'src/staff.js'), store = charge(dir, 'src/store.js'), tb = charge(dir, 'src/tempbans.js');
  store.set('g', 'tempbans', { u: { userId: 'u', until: Date.now() + 1e6 } });
  const avant = JSON.stringify(tb.items('g'));
  let vu;
  const guild = { id: 'g', roles: { cache: new Collection() }, members: { cache: new Collection(), fetch: async () => {}, unban: async () => { throw Object.assign(new Error('non'), { code: 50013 }); } }, client: { users: { fetch: async () => ({ username: 'u' }) } } };
  await st.onInteraction({ customId: 'st_lift', values: ['ban:u'], guild, guildId: 'g', user: { id: '1', tag: 'a' }, memberPermissions: { has: () => true }, deferUpdate: async () => {}, editReply: async p => { vu = p; } });
  assert.match(tout(vu), /pas pu le débannir/);
  assert.equal(JSON.stringify(tb.items('g')), avant);
});

test('commandes publiques : désactivées au départ et après +resetperm, une sauvegarde dit ce qu’elle fait', async () => {
  for (const bot of AVEC_ROLES) {
    const dir = copieBot(bot);
    const perms = charge(dir, 'src/publicdefault.js'), defs = charge(dir, 'src/slash/catalog-permission.js');
    assert.equal(perms.state('g').public.enabled, false, bot);
    const dit = [];
    const lance = (nom, args) => defs[nom].execute({ guildId: 'g', guild: { id: 'g', ownerId: '1', roles: { cache: new Collection() }, channels: { cache: new Collection() } }, user: { id: '1' }, member: membre, memberPermissions: { has: () => true }, channel: { id: 'c' }, viaPrefix: true, options: { getString: k => args[k] ?? null, getChannel: () => null }, reply: async p => { dit.push(texte(p)); } });
    await lance('public', { action: 'on' });
    assert.equal(perms.state('g').public.enabled, true, bot);
    await lance('resetperm', { cible: 'public' });
    assert.match(dit.at(-1), /désactivées/);
    assert.equal(perms.state('g').public.enabled, false, bot);
    perms.configs('g').vieux = { grants: {}, public: { enabled: true, channels: {} } };
    await lance('configperm', { action: 'view', nom: 'vieux' });
    assert.match(dit.at(-1), /Commandes publiques :\*\* désactivées/, bot);
    assert.match(tout(perms.renderHelpAll({ id: 'g', client: {} }, '1', '0', 0, '+')), /Désactivées pour les membres/);
  }
});

test('compte à rebours : une date qui avance seule, et @everyone réservé à qui peut le mentionner', async () => {
  const dir = copieBot('Gestion');
  const pg = charge(dir, 'src/programmes.js'), store = charge(dir, 'src/store.js');
  const dit = [];
  const lance = (everyone, droit) => pg.rebours({ guildId: 'g', channelId: 'c', client: {}, viaPrefix: true, memberPermissions: { has: p => droit || p !== PermissionFlagsBits.MentionEveryone }, options: { getString: k => (k === 'quand' ? '3j' : 'Fête'), getBoolean: () => everyone }, reply: async p => { dit.push(tout(p)); return { id: 'm' }; } });
  await lance(true, false);
  assert.match(dit.at(-1), /Mentionner @everyone/);
  assert.equal(store.peek('g', 'programmes'), undefined);
  await lance(false, false);
  assert.match(dit.at(-1), /Fin <t:\d+:R>/);
  assert.equal(store.peek('g', 'programmes')[0].auto, true, 'plus rien à modifier avant la fin');
});

test('prison : partir et revenir ne libère pas, sauf si le rôle a été retiré avant', async () => {
  for (const bot of BOTS) {
    const dir = copieBot(bot), prison = charge(dir, 'src/prison.js'), store = charge(dir, 'src/store.js');
    const R = '300000000000000001', role = { id: R, editable: true }, guild = { id: 'g', roles: { cache: new Collection([[R, role]]) }, channels: { cache: new Collection() } }, donnes = [];
    Object.assign(store.get('g', 'prison', {}), { enabled: true, jailChannelId: 'c', roleId: R });
    const membre = (...roles) => ({ id: 'u', guild, roles: { cache: new Collection(roles.map(r => [r, { id: r }])), add: async r => { donnes.push(r.id); } } });
    store.set('g', 'prisoners', { u: ['ancien'] });
    prison.onLeave(membre(R));
    assert.equal(await prison.onJoin(membre()), true, bot); assert.deepEqual(donnes, [R]);
    assert.deepEqual(store.peek('g', 'prisoners').u, ['ancien'], 'les anciens rôles attendent la libération');
    prison.onUpdate(membre(R), membre()); // un admin retire le rôle à la main
    assert.equal(await prison.onJoin(membre()), false);
    store.set('g', 'prisoners', { u: [] });
    prison.onLeave(membre()); // parti sans le rôle
    assert.equal(await prison.onJoin(membre()), false); assert.equal(donnes.length, 1);
  }
});

test('soutien : un rôle qui a des permissions de modération est refusé', async () => {
  for (const bot of BOTS) {
    const dir = copieBot(bot), sou = charge(dir, 'src/soutien.js'), store = charge(dir, 'src/store.js');
    const essai = async droits => {
      let dit = '';
      const role = { id: '5', managed: false, editable: true, permissions: new PermissionsBitField(droits) }, guild = { id: 'g', name: 'S', roles: { cache: new Collection([['5', role]]) }, members: { cache: new Collection(), fetch: async () => new Collection() } };
      await sou.onInteraction({ customId: 'sou_rstatus:1', user: { id: '1' }, guild, guildId: 'g', member: membre, memberPermissions: { has: () => true }, client: { user: { id: '9' } }, roles: new Collection([['5', role]]), values: ['5'], isButton: () => false, isRoleSelectMenu: () => true, isStringSelectMenu: () => false, isModalSubmit: () => false, update: async () => {}, deferUpdate: async () => {}, editReply: async () => {}, reply: async p => { dit = JSON.stringify(p); }, message: { edit: async () => {} } });
      return dit;
    };
    assert.match(await essai([PermissionFlagsBits.BanMembers]), /permissions de modération/);
    assert.equal(JSON.stringify(store.peek('g', 'soutien') || {}).includes('"statusRole":"5"'), false);
    assert.doesNotMatch(await essai([]), /permissions de modération/);
  }
});

test('réponses automatiques : pages, réponse vide refusée, suppression par le mot', async () => {
  const dir = copieBot('Gestion');
  const cm = charge(dir, 'src/communaute.js'), store = charge(dir, 'src/store.js');
  const ar = store.get('g', 'autoreply', { list: [] });
  ar.list = Array.from({ length: 25 }, (_, k) => ({ trigger: `mot${k}`, reply: 'oui', exact: false }));
  let vu, refus;
  const clic = (customId, extra) => cm.onInteraction({ customId, guildId: 'g', memberPermissions: { has: () => true }, update: async p => { vu = p; }, reply: async p => { refus = tout(p); }, ...extra });
  await clic('cm_ar_page:1');
  assert.match(tout(vu), /mot24[^]*Page 2 sur 2/);
  ar.list.shift();
  await clic('cm_ar_del', { values: ['t:mot5'] });
  assert.ok(!ar.list.some(r => r.trigger === 'mot5') && ar.list.length === 23);
  await clic('cm_ar_save', { fields: { getTextInputValue: k => (k === 'trigger' ? 'ip' : '   '), getRadioGroup: () => 'contient' } });
  assert.match(refus, /réponse est vide/);
});

test('quota et rôles : les menus montrent le choix en cours, et un panneau trop grand est refusé clairement', async () => {
  const dir = copieBot('Gestion');
  const qt = charge(dir, 'src/quota.js'), rm = charge(dir, 'src/rolemenu.js'), guild = serveur();
  const role = guild.roles.cache.firstKey();
  qt._test.conf('g').staffRoles = [role, 'supprimé'];
  let vu;
  await qt.onInteraction({ customId: 'qt_nav', values: ['roles'], guild, guildId: 'g', memberPermissions: { has: () => true }, update: async p => { vu = p; } });
  assert.deepEqual(ids(vu).find(c => c.custom_id === 'qt_staff').default_values.map(x => x.id), [role]);
  let sent, dit;
  await rm.open({ guild, author: { id: '1' }, channel: { send: async p => { sent = p; return { id: 'panneau' }; } } });
  const d = charge(dir, 'src/store.js').get('g', 'rolemenu', {}).draft;
  Object.assign(d, { mode: 'container', channelId: guild.channels.cache.firstKey(), container: Array.from({ length: 20 }, () => ({ t: 'text', content: 'a' })), options: Array.from({ length: 20 }, (_, k) => ({ id: `o${k}`, roleId: role, text: 'r', description: '', emoji: null, color: 'grey' })) });
  assert.ok(sent);
  await rm.onInteraction({ customId: 'rmb_validate:1', guild, channelId: 'c', user: { id: '1' }, member: membre, message: { id: 'panneau' }, isModalSubmit: () => false, isButton: () => true, deferReply: async () => {}, editReply: async p => { dit = texte(p); } });
  assert.match(dit, /Trop de choses/);
});
