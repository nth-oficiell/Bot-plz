// /setupall de Tribunal et de Games : le plan, l'installation, ce qui existe déjà, l'annulation. Et /auto de Games.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { ChannelType: T, Collection, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { copieBot, texte } = require('./outils');

const GID = '100000000000000001';
let serie = 700000000000000000n;
const id = () => String(++serie);

// Un faux serveur qui crée et supprime vraiment salons et rôles, et refuse les permissions que le bot n'a pas.
function monde(bot, { salons = [], roles = [], perms = PermissionsBitField.All, vanity = null } = {}) {
  const dir = copieBot(bot), m = f => require(path.join(dir, 'src', f));
  const run = m('cmds'), reg = m('reglages'), w = { run, reg, m, envois: [], supprimes: [] };
  const R = new Collection(), C = new Collection(), moi = { id: '900000000000000009', permissions: new PermissionsBitField(perms) };
  const role = ({ nom, droits = [], pos = R.size, rid = id(), managed = false, mentionable = false }) => {
    const r = { id: rid, name: nom, position: pos, managed, mentionable, editable: true, permissions: new PermissionsBitField(droits), delete: async () => { R.delete(rid); w.supprimes.push(nom); } };
    R.set(rid, r); return r;
  };
  role({ nom: '@everyone', rid: GID, droits: [P.ViewChannel, P.SendMessages, P.Connect] });
  const guild = w.guild = { id: GID, name: 'La Taverne', ownerId: '1', vanityURLCode: vanity, roles: { cache: R }, channels: { cache: C }, members: { me: moi, cache: new Collection(), fetch: async () => null } };
  const salon = ({ nom, type = T.GuildText, prive = false, parentId = null, over }) => {
    const cid = id(), bits = new Collection((over || (prive ? [{ id: GID, deny: [P.ViewChannel] }] : [])).map(o => [o.id, { id: o.id, type: o.type ?? 0, allow: new PermissionsBitField(o.allow || []), deny: new PermissionsBitField(o.deny || []) }]));
    const ch = {
      id: cid, name: nom, type, parentId, guild, permissionOverwrites: { cache: bits }, recus: new Collection(),
      permissionsFor: qui => { const p = new PermissionsBitField(qui.permissions.bitfield), o = bits.get(qui.id); return o ? p.remove(o.deny.bitfield).add(o.allow.bitfield) : p; },
      delete: async () => { C.delete(cid); w.supprimes.push(nom); },
      send: async p => { const msg = { id: id(), t: texte(p), epingle: false, pin: async () => { msg.epingle = true; } }; ch.recus.set(msg.id, msg); w.envois.push([nom, msg.t]); return msg; },
      messages: { delete: async x => { ch.recus.delete(x); }, fetch: async () => null },
    };
    C.set(cid, ch); return ch;
  };
  guild.channels.create = async o => {
    for (const x of o.permissionOverwrites || []) for (const b of [...(x.allow || []), ...(x.deny || [])]) assert.ok(moi.permissions.has(b), 'Discord refuse un droit que le bot n’a pas');
    return salon({ nom: o.name, type: o.type, parentId: o.parent || null, over: o.permissionOverwrites });
  };
  guild.roles.create = async o => { assert.ok(moi.permissions.has(P.ManageRoles)); assert.deepEqual(o.permissions, [], 'un rôle créé n’a aucun pouvoir'); return role({ nom: o.name }); };
  const S = w.S = {}, O = w.O = {};
  for (const s of salons) S[s.nom] = salon(s);
  for (const r of roles) O[r.nom] = role(r);
  const client = w.client = { user: { id: moi.id, displayAvatarURL: () => 'https://x.fr/a.png' }, guilds: { cache: new Collection([[GID, guild]]) }, botOwner: u => u === '1', commands: new Collection() };
  const gerant = { id: '400000000000000001', permissions: new PermissionsBitField([P.ManageGuild]), roles: { cache: new Collection() } };
  w.ici = S.general || salon({ nom: 'general' });
  w.dit = async (content, qui = gerant) => {
    const vus = [], channel = { ...w.ici, send: async p => { vus.push(texte(p)); return {}; } };
    await run.prefix({ guild, channel, member: qui, author: { id: qui.id }, content }, client);
    return vus.join('\n');
  };
  w.clic = async (customId, values, champ, qui = gerant) => {
    const vu = [], note = async p => { vu.push(p.components ? texte(p) : ''); }, i = { guild, client, channel: w.ici, member: qui, user: { id: qui.id }, customId, values, fields: { getTextInputValue: () => champ }, reply: note, followUp: note, update: note, editReply: note, deferUpdate: async () => { i.deferred = true; }, showModal: async f => { w.forme = f.toJSON(); } };
    await run.interaction(i);
    return vu.at(-1);
  };
  w.by = gerant.id; w.salon = nom => C.find(ch => ch.name === nom); w.role = nom => R.find(r => r.name === nom);
  w.voit = (ch, r) => ch.permissionsFor(r).has(P.ViewChannel);
  return w;
}

test('Tribunal : /setupall montre son plan sans rien toucher, puis crée tout', async () => {
  const w = monde('Tribunal', { roles: [{ nom: 'Modérateur', droits: [P.KickMembers] }, { nom: 'Fondateur', droits: [P.Administrator] }], salons: [{ nom: 'general' }, { nom: 'Vocal 1', type: T.GuildVoice }, { nom: 'Vocal privé', type: T.GuildVoice, prive: true }] });
  const avant = [w.guild.channels.cache.size, w.guild.roles.cache.size], plan = await w.dit('T?setupall');
  assert.match(plan, /## Tout installer[\s\S]*Signalements :\*\* salon privé « signalements » à créer[\s\S]*Panneau pour signaler[\s\S]*Signaler depuis un vocal :\*\* dans 1 vocal[\s\S]*Classement des agents[\s\S]*Demandes de ban[\s\S]*Fiches de preuves/);
  assert.match(plan, new RegExp(`Équipe :\\*\\* <@&${w.O['Modérateur'].id}>`));
  assert.doesNotMatch(plan, new RegExp(w.O.Fondateur.id), 'un administrateur voit déjà tout');
  assert.match(plan, /Juges :\*\* rôle « Juge » à créer/);
  assert.deepEqual([w.guild.channels.cache.size, w.guild.roles.cache.size], avant, 'rien n’est créé avant le clic');
  const fin = await w.clic(`tout:go:${w.by}`), g = w.reg.get(GID);
  assert.match(fin, /## C’est installé/); assert.doesNotMatch(fin, /pas fait/);
  const prives = ['signalements', 'classement-agents', 'demandes-ban', 'fiches-preuves'].map(w.salon), tous = w.guild.roles.cache.get(GID);
  for (const ch of prives) {
    assert.equal(w.voit(ch, tous), false, `${ch.name} est privé`);
    assert.equal(w.voit(ch, w.O['Modérateur']), true); assert.equal(w.voit(ch, w.role('Juge')), true);
  }
  assert.equal(w.voit(w.salon('signaler'), tous), true); assert.equal(w.salon('signaler').permissionsFor(tous).has(P.SendMessages), false);
  assert.deepEqual([g.sig_salon, g.cls_salon, g.dem_salon, g.fic_salon], prives.map(c => c.id));
  assert.deepEqual([g.equipe, g.sig_ping, g.fic_juges, g.dem_ping, g.inv_salons], [[w.O['Modérateur'].id], [w.O['Modérateur'].id], [w.role('Juge').id], [w.role('Juge').id], [w.S['Vocal 1'].id]]);
  assert.ok(w.envois.some(([n, t]) => n === 'signaler' && /Signaler quelqu’un/.test(t))); assert.ok(w.salon('demandes-ban').recus.first().epingle);
  assert.match(await w.dit('T?setupall'), /Tout est déjà en place/);
});

test('Tribunal : /setupall garde ce qui est réglé, reprend les salons du serveur, et s’annule', async () => {
  const w = monde('Tribunal', { roles: [{ nom: '⚖️ Juge', droits: [] }, { nom: 'Helper', droits: [P.ModerateMembers] }], salons: [{ nom: 'general' }, { nom: '🚨・signalements', prive: true }, { nom: '📌・signaler' }, { nom: '📁・preuves-perso', prive: true }] });
  w.reg.set(w.guild, 'fic_salon', w.S['📁・preuves-perso'].id);
  const plan = await w.dit('T?setupall');
  assert.match(plan, new RegExp(`Signalements :\\*\\* dans ton salon <#${w.S['🚨・signalements'].id}>`));
  assert.match(plan, new RegExp(`Panneau pour signaler :\\*\\* dans ton salon <#${w.S['📌・signaler'].id}>`));
  assert.match(plan, new RegExp(`Fiches de preuves :\\*\\* déjà dans <#${w.S['📁・preuves-perso'].id}>`));
  assert.match(await w.clic(`tout:pick:${w.by}`, ['sig', 'panneau', 'dem']), /Classement des agents :\*\*[^\n]*laissé de côté/);
  await w.clic(`tout:go:${w.by}`);
  const g = w.reg.get(GID);
  assert.equal(g.sig_salon, w.S['🚨・signalements'].id); assert.deepEqual(g.fic_juges, [w.O['⚖️ Juge'].id]); assert.equal(g.cls_salon, null);
  assert.ok(w.salon('⚖️・demandes-ban'), 'le nouveau salon s’écrit comme les autres');
  assert.equal(w.S['📌・signaler'].recus.size, 1);
  w.reg.set(w.guild, 'sig_ping', [w.O['⚖️ Juge'].id]); // changé à la main après l'installation
  assert.match(await w.clic(`tout:undo:${w.by}`), /Je supprime 2 salons et catégories/);
  assert.equal(w.supprimes.length, 0, 'rien n’est supprimé avant la confirmation');
  assert.match(await w.clic(`tout:oui:${w.by}`), /Tout est annulé/);
  assert.deepEqual(w.supprimes.sort(), ['Tribunal', '⚖️・demandes-ban']);
  assert.deepEqual([g.sig_salon, g.dem_salon, g.equipe, g.fic_salon, g.sig_ping], [null, null, [], w.S['📁・preuves-perso'].id, [w.O['⚖️ Juge'].id]]);
  assert.equal(w.S['📌・signaler'].recus.size, 0, 'le panneau posté est retiré');
});

test('/setupall : sur un serveur fermé, un salon vu par les membres n’est pas pris pour un salon privé', async () => {
  const w = monde('Tribunal', { roles: [{ nom: 'Membre', droits: [] }, { nom: 'Modo', droits: [P.BanMembers] }] }), M = w.O.Membre.id;
  const vu = [{ id: GID, deny: [P.ViewChannel] }, { id: M, allow: [P.ViewChannel, P.SendMessages] }];
  w.ici.permissionOverwrites.cache.set(GID, { id: GID, type: 0, allow: new PermissionsBitField(), deny: new PermissionsBitField([P.ViewChannel]) });
  w.ici.permissionOverwrites.cache.set(M, { id: M, type: 0, allow: new PermissionsBitField([P.ViewChannel]), deny: new PermissionsBitField() });
  const membres = await w.guild.channels.create({ name: 'signalements', type: T.GuildText, permissionOverwrites: vu });
  const plan = await w.dit('T?setupall');
  assert.match(plan, /Signalements :\*\* salon privé « signalements » à créer/);
  assert.match(plan, new RegExp(`Panneau pour signaler :\\*\\* dans ton salon <#${membres.id}>`));
  membres.delete(); await w.clic(`tout:go:${w.by}`);
  const salon = w.salon('signaler');
  assert.equal(w.voit(salon, w.guild.roles.cache.get(GID)), false, 'fermé à ceux qui n’ont pas le rôle'); assert.equal(w.voit(salon, w.O.Membre), true); 
  assert.equal(w.voit(w.salon('signalements'), w.O.Membre), false);
});

test('/setupall : réservé aux gérants, et clair quand il manque une permission', async () => {
  const w = monde('Tribunal', { perms: [P.ViewChannel, P.SendMessages] });
  const membre = { id: '400000000000000002', permissions: new PermissionsBitField(), roles: { cache: new Collection() } };
  assert.match(await w.dit('T?setupall', membre), /réservée aux gérants/);
  assert.match(await w.clic(`tout:go:${membre.id}`, null, null, membre), /plus accès/);
  assert.match(await w.clic(`tout:go:${w.by}`, null, null, membre), /à une autre personne/);
  assert.match(await w.dit('T?setupall'), /Il me manque « Gérer les salons »/);
  assert.match(await w.clic(`tout:go:${w.by}`), /Il me manque « Gérer les salons »/);
  const sans = monde('Tribunal', { perms: [P.ViewChannel, P.SendMessages, P.ManageChannels] });
  await sans.dit('T?setupall');
  const fin = await sans.clic(`tout:go:${sans.by}`);
  assert.match(fin, /Équipe :\*\* pas fait, il me manque la permission « Gérer les rôles »/); assert.match(fin, /Signalements :\*\* reçus dans/);
});

test('Games : /setupall prépare le salon, le rythme, le podium et les rôles, puis s’annule', async () => {
  const w = monde('Games', { vanity: 'taverne', roles: [{ nom: 'Animateur', droits: [] }, { nom: 'Joueur', droits: [P.BanMembers] }], salons: [{ nom: 'Discussion', type: T.GuildCategory }] });
  w.ici.parentId = w.S.Discussion.id;
  const plan = await w.dit('G?setupall');
  assert.match(plan, /Parties automatiques :\*\* salon « jeux » à créer, toutes les 30 minutes[\s\S]*Podium de la semaine[\s\S]*Champion de la semaine[\s\S]*Rôles à gagner[\s\S]*Bonus de statut :\*\* \+1 point avec \*\*\/taverne\*\*/);
  assert.match(await w.clic(`tout:plus:${w.by}:rythme`, ['60']), /salon « jeux » à créer, toutes les heures/);
  const fin = await w.clic(`tout:go:${w.by}`), g = w.reg.get(GID), jeux = w.salon('jeux');
  assert.match(fin, /C’est installé/); assert.doesNotMatch(fin, /pas fait/); assert.match(fin, /\[Lancer une partie maintenant\]/);
  assert.deepEqual([g.salons, g.on, g.min, g.max, g.messages, g.annonce, g.mot, g.equipe], [[jeux.id], true, 60, 60, 0, true, 'taverne', [w.O.Joueur.id]]);
  assert.equal(jeux.parentId, w.S.Discussion.id, 'rangé avec le salon de discussion');
  const paliers = w.m('points').get(GID).paliers;
  assert.deepEqual(paliers.map(t => t.pts), [25, 100, 300]);
  assert.ok(!paliers.some(t => t.role === w.O.Joueur.id), 'un rôle qui a des pouvoirs n’est jamais donné en récompense');
  assert.equal(g.topRole, w.role('Champion de la semaine').id);
  await w.clic(`tout:oui:${w.by}`);
  assert.deepEqual([g.salons, g.min, g.max, g.messages, g.annonce, g.mot, g.topRole, w.m('points').get(GID).paliers], [[], 5, 10, 5, false, '', null, []]);
  assert.equal(w.supprimes.length, 5, 'un salon et quatre rôles');
});

test('Games : /auto lance une partie à l’intervalle choisi, compté depuis la dernière', async () => {
  const w = monde('Games'), partie = w.m('partie'), g = w.reg.get(GID), min = 60000;
  let now = Date.parse('2027-01-06T12:00:00Z');
  partie.horloge.now = () => now;
  const passe = async ms => { now += ms; await partie.tick(w.client); };
  for (const j of Object.keys(w.m('jeux').GAMES)) w.reg.set(w.guild, `j_${j}`, j === 'calcul');
  assert.match(await w.dit('G?auto 30m'), /toutes les 30 minutes[\s\S]*même si personne ne parle[\s\S]*J’ai choisi ce salon/);
  assert.deepEqual([g.salons, g.min, g.max, g.messages], [[w.ici.id], 30, 30, 0]);
  const ecrit = () => partie.answer({ guild: w.guild, channel: w.ici, member: { id: '5' }, author: { id: '5' }, content: 'salut', createdTimestamp: now }, w.client);
  await passe(29 * min); assert.equal(partie.parties.size, 0, 'pas encore');
  await passe(min); assert.equal(partie.parties.size, 1); const debut = now;
  await passe(61000); assert.equal(partie.parties.size, 0, 'finie');
  // Le manager redémarre : le rythme continue.
  partie.rythme.clear();
  await passe(debut + 29 * min - now); assert.equal(partie.parties.size, 0);
  await passe(min); assert.equal(partie.parties.size, 1, 'trente minutes après le début de la précédente');
  await ecrit(); await passe(61000);
  // Trois parties sans un seul message : le bot attend.
  for (let n = 0; n < 3; n++) { await passe(30 * min); assert.equal(partie.parties.size, 1, `partie ${n + 1}`); await passe(61000); }
  await passe(60 * min); assert.equal(partie.parties.size, 0, 'personne : en pause');
  assert.match(await w.dit('G?auto'), /en pause, la prochaine partie arrive dès que quelqu’un écrit/);
  await ecrit(); await passe(1000); assert.equal(partie.parties.size, 1, 'quelqu’un écrit : ça repart');
});

test('Games : le panneau de /auto change le rythme, la condition et la pause', async () => {
  const w = monde('Games'), g = w.reg.get(GID), p = (k, ...x) => w.clic(`auto:${k}:${w.by}`, ...x);
  assert.match(await w.dit('G?auto'), /au hasard, entre 5 et 10 minutes[\s\S]*Choisis au moins un salon/);
  assert.match(await p('jouer'), /Choisis d’abord un salon/);
  assert.match(await p('salons', [w.ici.id]), new RegExp(`<#${w.ici.id}> : prochaine partie`));
  assert.match(await p('quand', ['discute']), /5 messages de 2 personnes/);
  assert.match(await p('rythme', ['120']), /toutes les 2 heures/); assert.deepEqual([g.min, g.max, g.messages], [120, 120, 0]);
  await p('quand', ['discute']);
  await p('rythme', ['60']); assert.deepEqual([g.min, g.messages], [60, 5], 'un choix fait ensuite est gardé');
  await p('rythme', ['autre']); assert.match(JSON.stringify(w.forme), /auto:form/);
  assert.match(await p('form', null, '1h30'), /toutes les 1 h 30/); assert.equal(g.max, 90);
  assert.match(await p('form', null, 'demain'), /Durée non comprise/); assert.match(await p('form', null, '3j'), /entre 1 minute et 24 heures/);
  assert.match(await p('on'), /En pause : aucune partie/); assert.equal(g.on, false);
  assert.match(await p('rythme', ['hasard']), /au hasard, entre 5 et 10 minutes/);
});
