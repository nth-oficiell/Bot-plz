// Le bot Tribunal, avec un faux Discord qui refuse ce que le vrai refuserait (pièces jointes, limites).
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Collection, PermissionsBitField } = require('discord.js');
const { copieBot, copieManager, texte } = require('./outils');

const H = 3600000;
let serie = 500000000000000000n;
const id = () => String(++serie);

// ---------- Les limites d'un message ----------
function verifie(p) {
  let n = 0, t = 0;
  const lire = c => {
    n++;
    if (c.type === 10) t += c.content.length;
    if (c.type === 1) assert.ok(c.components.length <= 5, 'cinq boutons au plus par ligne');
    [...(c.components || []), c.accessory].filter(Boolean).forEach(lire);
  };
  json(p.components).forEach(lire);
  assert.ok(n <= 40, `${n} composants`);
  assert.ok(t <= 4000, `${t} caractères`);
}
const json = l => (l || []).map(c => structuredClone(c.toJSON ? c.toJSON() : c));
// Comme Discord : un « attachment://nom » doit désigner un fichier envoyé, ou gardé avec son id et son nom.
function poser(p, avant = new Map()) {
  verifie(p);
  const la = new Map();
  for (const a of p.attachments || []) {
    if (a.filename === undefined) continue; // les fiches ajoutées par discord.js pour les fichiers neufs
    assert.equal(avant.get(a.filename), a.id, `pièce inconnue : ${a.filename}`);
    la.set(a.filename, a.id);
  }
  for (const f of p.files || []) la.set(f.name, id());
  const components = json(p.components);
  const lire = o => {
    if (!o || typeof o !== 'object') return;
    if (typeof o.url === 'string' && o.url.startsWith('attachment://')) {
      const nom = o.url.slice(13);
      assert.ok(la.has(nom), `fichier absent : ${nom}`);
      Object.assign(o, { url: `https://cdn.test/${nom}?ex=1`, attachment_id: la.get(nom) });
    }
    Object.values(o).forEach(lire);
  };
  lire(components);
  return { components, la };
}

// ---------- Le faux serveur ----------
function faux(config = {}) {
  const dir = copieBot('Tribunal', config), m = n => require(path.join(dir, 'src', n));
  const x = { dir, run: m('cmds'), noms: m('noms'), reg: m('reglages'), data: m('data'), sig: m('signalement'), fiches: m('fiches'), classement: m('classement'), demandes: m('demandes'), pieces: m('pieces'), boucle: m('boucle'), envois: [], mps: [], bans: new Map(), journal: [], roles: new Collection(), membres: new Collection(), salons: new Collection(), voix: new Collection() };
  x.sig.ATTENTE.ms = 0;
  Object.assign(x.fiches.ATTENTE, { audit: 0, reponse: 0, groupe: 0 });
  const role = (nom, position) => { const r = { id: id(), name: nom, position }; x.roles.set(r.id, r); return r; };
  x.staff = role('Agents', 5); x.juges = role('Juges', 6); x.bot = role('Bot', 10); x.bas = role('Membre', 1);
  x.membre = (nom, { roles = [x.bas], perms = [], bot = false } = {}) => {
    const u = id(), cache = new Collection(roles.map(r => [r.id, r]));
    const mm = { id: u, displayName: nom, user: { id: u, username: nom, bot }, roles: { cache, get highest() { return { position: Math.max(0, ...cache.map(r => r.position)) }; } }, permissions: new PermissionsBitField(perms), voice: {}, actions: [], displayAvatarURL: () => null, timeout: async ms => mm.actions.push(['timeout', ms]), kick: async () => mm.actions.push(['kick']) };
    x.membres.set(u, mm);
    return mm;
  };
  x.salon = nom => {
    const ch = { id: id(), name: nom, permissionsFor: () => new PermissionsBitField(PermissionsBitField.All), recus: new Collection() };
    ch.send = async p => {
      const { components, la } = poser(p);
      const msg = { id: id(), channel: ch, createdTimestamp: Date.now(), components, la, attachments: new Collection(), payload: p, edits: 0 };
      msg.edit = async q => { const r = poser(q, msg.la); Object.assign(msg, { components: r.components, la: r.la }); msg.edits++; return msg; };
      msg.delete = async () => { ch.recus.delete(msg.id); };
      ch.recus.set(msg.id, msg); x.envois.push(msg);
      return msg;
    };
    ch.messages = { fetch: async o => { const msg = ch.recus.get(o.message || o); if (!msg) throw Object.assign(new Error('x'), { code: 10008 }); return msg; } };
    x.salons.set(ch.id, ch);
    return ch;
  };
  const moi = x.membre('tribunal', { roles: [x.bot], perms: PermissionsBitField.All, bot: true });
  const users = { fetch: async u => ({ id: u, username: x.membres.get(u)?.user.username || `parti${u.slice(-3)}`, bot: x.membres.get(u)?.user.bot || false, send: async p => { x.mps.push([u, texte(p)]); } }), cache: new Map() };
  x.client = { user: { id: moi.id, displayAvatarURL: () => 'https://x.fr/a.png' }, users, token: 'faux', ws: {}, botOwner: u => u === '1', commands: new Collection() };
  x.guild = {
    id: '100000000000000001', name: 'La Taverne', ownerId: id(), client: x.client, roles: { cache: x.roles }, channels: { cache: x.salons }, voiceStates: { cache: x.voix },
    members: { me: moi, cache: x.membres, fetch: async u => x.membres.get(u) || Promise.reject(new Error('absent')), ban: async (u, o) => { x.bans.set(u, o.reason); x.attente = x.fiches.surBan({ guild: x.guild, user: { id: u, username: x.membres.get(u)?.user.username || 'parti' } }); } },
    bans: { fetch: async o => (x.bans.has(o.user) ? {} : Promise.reject(new Error('non banni'))), remove: async u => { if (!x.bans.delete(u)) throw Object.assign(new Error('x'), { code: 10026 }); await x.fiches.surDeban({ guild: x.guild, user: { id: u } }); } },
    fetchAuditLogs: async ({ type }) => ({ entries: new Collection(x.journal.filter(e => e.type === type).map((e, k) => [String(k), e])) }),
  };
  x.client.guilds = { cache: new Collection([[x.guild.id, x.guild]]) };
  x.agent = x.membre('agent', { roles: [x.staff] }); x.agent2 = x.membre('agent2', { roles: [x.staff] }); x.juge = x.membre('juge', { roles: [x.juges] });
  x.gerant = x.membre('gerant', { perms: ['ManageGuild'], roles: [x.juges] }); x.alice = x.membre('alice'); x.bob = x.membre('bob');
  x.sigs = x.salon('signalements'); x.dems = x.salon('demandes'); x.fic = x.salon('preuves'); x.cls = x.salon('classement'); x.ici = x.salon('ici'); x.voc = x.salon('vocal');
  for (const [k, v] of Object.entries({ equipe: [x.staff.id], fic_juges: [x.juges.id], sig_salon: x.sigs.id, dem_salon: x.dems.id, fic_salon: x.fic.id, cls_salon: x.cls.id, sig_delai: 0 })) assert.equal(x.reg.set(x.guild, k, v), null);
  x.enVocal = mm => x.voix.set(mm.id, { channelId: x.voc.id });
  // Une commande tapée avec le préfixe.
  x.dit = async (qui, contenu, files = []) => {
    const avant = x.envois.length;
    const message = { guild: x.guild, member: qui, author: qui.user, content: contenu, channel: x.ici, attachments: new Collection(files.map((f, k) => [String(k), f])), delete: async () => {} };
    assert.ok(await x.run.prefix(message, x.client), contenu);
    return x.envois.slice(avant).map(msg => texte(msg)).join('\n');
  };
  // Un clic, un menu ou un formulaire.
  x.clic = async (qui, customId, { msg, values, champs = {}, fichiers } = {}) => {
    const vu = { textes: [], modal: null };
    const noter = p => { if (p.components) { verifie(p); vu.textes.push(texte(p)); } };
    const i = {
      guild: x.guild, member: qui, user: { ...qui.user }, client: x.client, customId, values, message: msg,
      fields: { getTextInputValue: k => champs[k] ?? '', getUploadedFiles: () => (fichiers ? new Collection(fichiers.map((f, k) => [String(k), f])) : null) },
      reply: async p => { i.replied = true; noter(p); }, followUp: async p => noter(p), showModal: async mo => { vu.modal = mo.toJSON(); },
      deferUpdate: async () => { i.deferred = true; i.surMessage = true; }, deferReply: async () => { i.deferred = true; },
      editReply: async p => { noter(p); if (i.surMessage && msg?.edit && (p.attachments || msg.channel)) await msg.edit(p); },
      update: async p => { noter(p); if (msg?.edit) await msg.edit(p); },
    };
    assert.ok(await x.run.interaction(i), customId);
    return { ...vu, t: vu.textes.join('\n') };
  };
  x.dernier = ch => ch.recus.last();
  x.banAudit = (cible, par, raison) => x.journal.push({ type: 22, targetId: cible, executorId: par.id, executor: par.user, reason: raison, createdTimestamp: Date.now() });
  return x;
}
const image = (nom = 'capture.png', size = 1000) => ({ name: nom, url: `https://cdn.test/formulaire/${nom}`, size, contentType: 'image/png' });

// ---------- A. Signalements ----------
test('Tribunal : un signalement du début à la fin, avec sa preuve gardée et le double clic', async () => {
  const x = faux();
  assert.match(await x.dit(x.alice, `T?signaler <@${x.bob.id}> il hurle`), /pas en vocal/);
  x.enVocal(x.bob);
  x.reg.set(x.guild, 'sig_ping', [x.staff.id]);
  await x.dit(x.alice, `T?signaler <@${x.bob.id}> il hurle`, [image()]);
  const msg = x.dernier(x.sigs), t = texte(msg);
  for (const b of ['Traiter', 'Refuser', 'Troll', 'Sanctionner', 'Aller au salon']) assert.ok(t.includes(`[${b}]`), b);
  assert.deepEqual(msg.payload.allowedMentions.roles, [x.staff.id]);
  assert.equal(msg.la.size, 2, 'la carte et la preuve');
  assert.match((await x.clic(x.alice, 'sig:traite:1', { msg })).t, /Seule l’équipe/);
  // Deux agents en même temps : un seul gagne.
  const [a, b] = await Promise.all([x.clic(x.agent, 'sig:traite:1', { msg }), x.clic(x.agent2, 'sig:refuse:1', { msg })]);
  assert.match(b.t, /déjà pris : traité/);
  assert.doesNotMatch(a.t, /déjà pris/);
  const r = x.data.trouve(x.guild.id, 'sig', 1);
  assert.equal(r.state, 'traite'); assert.equal(r.by, x.agent.id);
  assert.equal(msg.la.size, 2, 'la preuve est toujours là après la décision');
  assert.ok([...msg.la.keys()].some(n => n.startsWith('preuve-')));
  const boutons = JSON.stringify(msg.components);
  assert.equal((boutons.match(/"disabled":true/g) || []).length, 4, 'les décisions sont coupées, le lien reste');
  assert.match(x.mps.find(p => p[0] === x.alice.id)[1], /a été traité/);
});

test('Tribunal : on ne traite ni son signalement ni celui qui nous vise ; délai, trolls et déblocage', async () => {
  const x = faux();
  x.reg.set(x.guild, 'sig_vocal', false); x.reg.set(x.guild, 'sig_trolls', 2); x.reg.set(x.guild, 'sig_delai', 5);
  await x.dit(x.agent, `T?signaler <@${x.agent2.id}> essai`);
  const msg = x.dernier(x.sigs);
  assert.match((await x.clic(x.agent, 'sig:traite:1', { msg })).t, /C’est ton signalement/);
  assert.match((await x.clic(x.agent2, 'sig:traite:1', { msg })).t, /te vise/);
  assert.match(await x.dit(x.agent, `T?signaler <@${x.bob.id}>`), /il y a peu/);
  for (let n = 2; n <= 3; n++) {
    x.data.get(x.guild.id).last = {};
    await x.dit(x.alice, `T?signaler <@${x.bob.id}> blague`);
    await x.clic(x.agent, `sig:troll:${n}`, { msg: x.dernier(x.sigs) });
  }
  x.data.get(x.guild.id).last = {};
  assert.match(await x.dit(x.alice, `T?signaler <@${x.bob.id}>`), /signalements abusifs/);
  assert.match((await x.clic(x.alice, 'psig:go')).t, /signalements abusifs/);
  await x.dit(x.gerant, `T?debloquer <@${x.alice.id}>`);
  assert.match(await x.dit(x.alice, `T?signaler <@${x.bob.id}>`), /envoyé/);
});

test('Tribunal : sanctionner respecte les permissions et les rôles, et un ban de ce bot fait sa fiche remplie', async () => {
  const x = faux();
  x.enVocal(x.bob);
  await x.dit(x.alice, `T?signaler <@${x.bob.id}> insultes`, [image()]);
  const msg = x.dernier(x.sigs);
  assert.match((await x.clic(x.agent, 'sig:san:1', { msg })).t, /permission/, 'l’équipe n’a pas le droit sans le réglage');
  x.reg.set(x.guild, 'equipe_sanctionne', true);
  assert.match((await x.clic(x.agent, 'sig:san:1', { msg })).t, /Quelle sanction/);
  x.bob.roles.cache.set(x.juges.id, x.juges);
  assert.match((await x.clic(x.agent, 'sigs:1', { values: ['ban'] })).t, /aussi haut que le tien/);
  x.bob.roles.cache.delete(x.juges.id);
  assert.match((await x.clic(x.agent, 'sigs:1', { values: ['ban'] })).t, /C’est fait/);
  await x.attente;
  assert.ok(x.bans.has(x.bob.id));
  const f = x.data.trouve(x.guild.id, 'fic', 1);
  assert.equal(f.state, 'valide'); assert.equal(f.reason, 'insultes'); assert.equal(f.by, x.agent.id); assert.equal(f.proofs.length, 1);
  const fiche = x.dernier(x.fic);
  assert.equal(fiche.la.size, 1, 'la preuve est recopiée dans la fiche');
  assert.match(texte(fiche), /Validé/);
  assert.match(texte(msg), /Signalement n° 1|<@/);
  assert.equal(x.data.trouve(x.guild.id, 'sig', 1).state, 'sanction');
});

test('Tribunal : invitation en vocal et relance', async () => {
  const x = faux();
  x.reg.set(x.guild, 'inv_on', true); x.reg.set(x.guild, 'inv_salons', [x.voc.id]); x.reg.set(x.guild, 'sig_relance', 10);
  x.enVocal(x.bob);
  await x.sig.vocal({ channelId: null }, { channelId: x.voc.id, member: x.bob, guild: x.guild });
  assert.match(texte(x.dernier(x.voc)), /Signaler quelqu’un/);
  x.voix.delete(x.bob.id);
  await x.sig.vocal({ channelId: x.voc.id }, { channelId: null, member: x.bob, guild: x.guild });
  assert.equal(x.voc.recus.size, 0, 'retirée au départ');
  x.enVocal(x.bob);
  await x.sig.vocal({ channelId: null }, { channelId: x.voc.id, member: x.bob, guild: x.guild });
  assert.equal(x.voc.recus.size, 0, 'pas deux invitations de suite');
  await x.dit(x.alice, `T?signaler <@${x.bob.id}>`);
  await x.sig.relance(x.guild, Date.now() + 11 * 60000);
  await x.sig.relance(x.guild, Date.now() + 30 * 60000);
  assert.equal(x.sigs.recus.filter(m => /attend toujours/.test(texte(m))).size, 1);
  assert.match(await x.dit(x.agent, 'T?signalements'), /n° 1/);
});

// ---------- B. Classement ----------
test('Tribunal : le classement n’est refait que si les chiffres changent, au plus toutes les 10 minutes', async () => {
  const x = faux(), now = Date.now();
  await x.classement.maj(x.guild, now);
  assert.equal(x.cls.recus.size, 1);
  const msg = x.dernier(x.cls);
  x.data.ajoute(x.guild.id, 'sig', { state: 'traite', at: now - 5000, doneAt: now, by: x.agent.id, target: x.bob.id, reporter: x.alice.id, proofs: [] });
  await x.classement.maj(x.guild, now + 60000);
  assert.equal(msg.edits, 0, 'moins de 10 minutes');
  await x.classement.maj(x.guild, now + 11 * 60000);
  await x.classement.maj(x.guild, now + 25 * 60000);
  assert.equal(msg.edits, 1, 'rien de neuf : pas de modification');
  x.data.ajoute(x.guild.id, 'sig', { state: 'refuse', at: now, doneAt: now + 3000, by: x.agent.id, target: x.bob.id, reporter: x.alice.id, proofs: [] });
  msg.createdTimestamp = now - H;
  await x.classement.maj(x.guild, now + 40 * 60000);
  assert.equal(x.cls.recus.size, 1);
  assert.notEqual(x.dernier(x.cls).id, msg.id, 'message neuf quand l’ancien est trop vieux');
  assert.equal(x.dernier(x.cls).payload.flags & 4096, 4096);
  assert.deepEqual(x.classement.chiffres(x.guild.id, 'mois', now).agents[0][1], { n: 2, temps: 8 });
  await x.dit(x.agent, 'T?agents semaine');
});

// ---------- C. Demandes ----------
test('Tribunal : demande de ban acceptée et refusée', async () => {
  const x = faux(), dehors = id();
  await x.dit(x.agent, `T?demandeban ${dehors} pub en privé`, [image()]);
  const msg = x.dernier(x.dems);
  assert.match(texte(msg), /Bannissement demandé[\s\S]*pub en privé/);
  x.gerant.permissions = new PermissionsBitField(['ManageGuild']);
  assert.match((await x.clic(x.agent2, 'dem:ok:1', { msg })).t, /pas la permission/);
  x.agent.permissions = new PermissionsBitField(['BanMembers']);
  assert.match((await x.clic(x.agent, 'dem:ok:1', { msg })).t, /ta propre demande/);
  await x.clic(x.gerant, 'dem:ok:1', { msg });
  await x.attente;
  assert.ok(x.bans.has(dehors));
  assert.match(texte(msg), /Bannissement accepté[\s\S]*Accepté par/);
  assert.equal(msg.la.size, 1, 'la preuve reste sur la demande');
  assert.equal(x.data.trouve(x.guild.id, 'fic', 1).proofs.length, 1);
  assert.match((await x.clic(x.gerant, 'dem:no:1', { msg })).t, /déjà été tranchée/);

  await x.dit(x.agent, `T?demandeban <@${x.bob.id}> spam`);
  const m2 = x.dernier(x.dems);
  assert.equal((await x.clic(x.gerant, 'dem:no:2', { msg: m2 })).modal.custom_id, 'dem:form:2');
  await x.clic(x.gerant, 'dem:form:2', { msg: m2, champs: { why: 'pas assez' } });
  assert.match(texte(m2), /Bannissement refusé[\s\S]*pas assez/);
  assert.ok(!x.bans.has(x.bob.id));
  assert.match(x.mps.at(-1)[1], /refusée/);
});

// ---------- D. Fiches ----------
test('Tribunal : ban à la main, justification, preuves gardées, validation', async () => {
  const x = faux();
  x.banAudit(x.bob.id, x.agent, 'pub');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  const msg = x.dernier(x.fic), f = x.data.trouve(x.guild.id, 'fic', 1);
  assert.equal(f.by, x.agent.id); assert.equal(f.how, 'main');
  assert.match(texte(msg), /Ajout à la banlist[\s\S]*ban à la main[\s\S]*Raison tapée dans la commande : pub[\s\S]*À justifier avant/);
  assert.match((await x.clic(x.alice, 'fic:rai:1', { msg })).t, /Seuls l’auteur/);
  await x.clic(x.agent, 'fic:frai:1', { msg, champs: { raison: 'Publicité en privé' } });
  assert.match((await x.clic(x.juge, 'fic:ok:1', { msg })).t, /Il manque/);
  assert.match((await x.clic(x.agent, 'fic:fpre:1', { fichiers: [image('gros.png', 20e6)] })).t, /trop gros/);
  assert.match((await x.clic(x.agent, 'fic:fpre:1', { fichiers: [{ ...image('a.exe'), contentType: 'application/x' }] })).t, /images et les vidéos/);
  await x.clic(x.agent, 'fic:fpre:1', { fichiers: [image('1.png')] });
  await x.clic(x.agent, 'fic:fpre:1', { fichiers: [image('2.png')], champs: { lien: 'https://exemple.fr/v' } });
  assert.equal(msg.la.size, 2, 'la première preuve reste visible');
  await x.clic(x.agent, 'fic:frai:1', { msg, champs: { raison: 'Publicité' } });
  assert.equal(msg.la.size, 2);
  assert.equal(x.fic.recus.filter(m => /Fiche n° 1 justifiée/.test(texte(m))).size, 1, 'les juges sont prévenus une fois');
  assert.match((await x.clic(x.agent, 'fic:ok:1', { msg })).t, /Seuls les juges/);
  await x.clic(x.juge, 'fic:ok:1', { msg });
  assert.match(texte(msg), /\*\*Validé\*\* par/);
  assert.doesNotMatch(texte(msg), /\[Valider\]/);
  assert.equal(msg.la.size, 2);
  assert.match((await x.clic(x.juge, 'fic:warn:1', { msg })).t, /averti \(1 avertissement\)/);
  assert.match((await x.clic(x.juge, 'fic:warn:1', { msg })).t, /déjà été averti/);
  assert.match(await x.dit(x.agent, `T?dossier <@${x.agent.id}>`), /Avertissements :\*\* 1/);
  assert.match(await x.dit(x.agent, 'T?fiche 1'), /Fiche n° 1/);
});

test('Tribunal : ban par la commande d’un autre bot, juge sur sa propre fiche, refus qui débannit', async () => {
  const x = faux(), sanction = x.membre('Sanction', { bot: true, roles: [x.bot] });
  x.fiches.voir({ guild: x.guild, author: x.juge.user, content: `-ban <@${x.bob.id}> pub mp` });
  x.bans.set(x.bob.id, '');
  x.banAudit(x.bob.id, sanction, '');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  const msg = x.dernier(x.fic), f = x.data.trouve(x.guild.id, 'fic', 1);
  assert.equal(f.by, x.juge.id);
  assert.match(texte(msg), /commande `-ban` \(bot Sanction\)[\s\S]*pub mp/);
  assert.match((await x.clic(x.juge, 'fic:no:1', { msg })).t, /Un autre juge/);
  await x.clic(x.gerant, 'fic:no:1', { msg });
  assert.ok(!x.bans.has(x.bob.id));
  assert.equal(f.state, 'refuse', 'le débannissement du bot n’est pas compté comme fait à la main');
  assert.match(texte(msg), /Non validé[\s\S]*débanni/);
  // Réponse à une commande « / », puis identifiant dans la raison du journal.
  x.fiches.voir({ guild: x.guild, author: sanction.user, interactionMetadata: { user: { id: x.agent.id } }, interaction: { commandName: 'ban' }, content: '', components: [] });
  x.banAudit(x.alice.id, sanction, '');
  await x.fiches.surBan({ guild: x.guild, user: x.alice.user });
  assert.equal(x.data.trouve(x.guild.id, 'fic', 2).by, x.agent.id);
  const c = x.membre('carl');
  x.journal.length = 0;
  const autre = x.membre('Autre', { bot: true });
  x.banAudit(c.id, autre, `Banni par agent2 (${x.agent2.id})`);
  await x.fiches.surBan({ guild: x.guild, user: c.user });
  assert.equal(x.data.trouve(x.guild.id, 'fic', 3).by, x.agent2.id);
  // Débanni à la main.
  x.bans.set(c.id, '');
  await x.guild.bans.remove(c.id);
  assert.equal(x.data.trouve(x.guild.id, 'fic', 3).state, 'debanni');
});

test('Tribunal : délai dépassé après un redémarrage, données abîmées mises de côté', async () => {
  const x = faux();
  x.banAudit(x.bob.id, x.agent, '');
  x.bans.set(x.bob.id, '');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  const msg = x.dernier(x.fic), f = x.data.trouve(x.guild.id, 'fic', 1);
  await x.fiches.echeances(x.guild, f.at + 31 * 60000);
  assert.match(texte(x.dernier(x.fic)), /La fiche n° 1 attend une raison et une preuve/);
  require(path.join(x.dir, 'src/store.js')).open('tribunal.json').flush();
  // Redémarrage : les modules sont relus, tout vient du fichier.
  for (const k of Object.keys(require.cache)) if (k.startsWith(x.dir)) delete require.cache[k];
  const fiches = require(path.join(x.dir, 'src/fiches.js'));
  await fiches.echeances(x.guild, f.at + 2 * H);
  assert.ok(!x.bans.has(x.bob.id), 'débanni');
  assert.match(texte(msg), /Temps dépassé[\s\S]*débanni/);

  const y = faux(), fichier = path.join(y.dir, 'data/tribunal.json');
  fs.writeFileSync(fichier, '{pas du json');
  await y.boucle.tour(y.client);
  assert.ok(fs.readdirSync(path.join(y.dir, 'data')).some(n => n.startsWith('tribunal.json.illisible-')));
  fs.writeFileSync(path.join(x.dir, 'data/tribunal.json'), JSON.stringify({ [x.guild.id]: { sig: 'non', fic: { 7: { n: 7 }, 8: 'x' }, n: null } }));
  for (const k of Object.keys(require.cache)) if (k.startsWith(x.dir)) delete require.cache[k];
  const data = require(path.join(x.dir, 'src/data.js'));
  assert.deepEqual(data.liste(x.guild.id, 'sig'), []);
  assert.equal(data.ajoute(x.guild.id, 'fic', { state: 'attente' }).n, 8);
});

test('Tribunal : auteurs ignorés, une seule fiche par ban, rafale regroupée sans débannissement', async () => {
  const x = faux();
  x.reg.set(x.guild, 'fic_ignores_ids', x.agent2.id);
  x.banAudit(x.bob.id, x.agent2, '');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  assert.equal(x.fic.recus.size, 0);
  x.banAudit(x.alice.id, x.agent, '');
  await Promise.all([1, 2].map(() => x.fiches.surBan({ guild: x.guild, user: x.alice.user })));
  assert.equal(x.fic.recus.size, 1);
  const foule = Array.from({ length: 30 }, (_, k) => x.membre(`raid${k}`));
  for (const m of foule) x.banAudit(m.id, x.agent, '');
  x.journal.reverse();
  for (const m of foule) await x.fiches.surBan({ guild: x.guild, user: m.user });
  const groupe = x.data.liste(x.guild.id, 'fic').filter(f => f.group);
  assert.equal(groupe.length, 1);
  assert.equal(groupe[0].group.length, 21);
  assert.equal(x.fic.recus.size, 11);
  await new Promise(ok => setTimeout(ok, 20));
  assert.match(texte(x.fic.recus.last()), /Membres bannis :\*\* 21[\s\S]*pas de débannissement automatique/);
  for (const m of foule) x.bans.set(m.id, '');
  await x.fiches.echeances(x.guild, Date.now() + 2 * H);
  assert.ok(x.bans.has(foule[29].id), 'la fiche de groupe ne débannit pas');
});

test('Tribunal : un ban fait seul par un bot, ou d’auteur inconnu, n’est jamais annulé par le délai', async () => {
  const x = faux(), garde = x.membre('garde', { bot: true });
  x.banAudit(x.bob.id, garde, 'spam');
  x.bans.set(x.bob.id, 'spam'); x.bans.set(x.alice.id, '');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  await x.fiches.surBan({ guild: x.guild, user: x.alice.user });
  assert.equal(x.fic.recus.size, 2);
  await x.fiches.echeances(x.guild, Date.now() + 5 * H);
  assert.ok(x.bans.has(x.bob.id) && x.bans.has(x.alice.id));
});

test('Tribunal : si Discord refuse de reprendre une image, elle est renvoyée', async () => {
  const { modifie } = faux().pieces, vus = [];
  const message = { components: [{ type: 12, items: [{ media: { url: 'https://cdn.test/a/preuve-1.png?ex=1', attachment_id: '9' } }] }] };
  await modifie(async p => { vus.push(p); if (vus.length === 1) throw Object.assign(new Error('refus'), { code: 50035 }); }, { components: [] }, [], message, ['preuve-1.png']);
  assert.deepEqual(vus[0].attachments, [{ id: '9', filename: 'preuve-1.png' }]);
  assert.equal(vus[1].files[0].name, 'preuve-1.png');
  assert.deepEqual(vus[1].attachments, []);
});

// ---------- Réglages, noms, écrans ----------
test('Tribunal : chaque écran tient dans les limites de Discord, et une commande se renomme', async () => {
  const x = faux({ ownerId: '1' }), chef = x.membre('chef');
  chef.id = chef.user.id = '1';
  for (const c of ['T?help', 'T?config', 'T?tribunal', 'T?noms', 'T?signalements', `T?dossier <@${x.bob.id}>`, 'T?panneau signalement', 'T?panneau ban']) await x.dit(chef, c);
  const ecran = x.dernier(x.ici);
  for (const s of require(path.join(x.dir, 'src/schema.js'))) {
    assert.ok(s.fields.length <= 10, s.title);
    await x.clic(chef, 'cfg:part:1', { msg: ecran, values: [s.id] });
    for (const f of s.fields) if (!['bool', 'text', 'long', 'number', 'image'].includes(f.type)) await x.clic(chef, `cfg:edit:1:${s.id}`, { msg: ecran, values: [f.key] });
  }
  // Une fiche pleine.
  x.banAudit(x.bob.id, x.agent, 'r'.repeat(500));
  x.reg.set(x.guild, 't_sous', 's'.repeat(300)); x.reg.set(x.guild, 't_image', 'https://x.fr/i.png');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  const msg = x.dernier(x.fic);
  await x.clic(x.agent, 'fic:frai:1', { msg, champs: { raison: 'R'.repeat(1000) } });
  for (let k = 0; k < 5; k++) await x.clic(x.agent, 'fic:fpre:1', { champs: { lien: `https://x.fr/${'a'.repeat(170)}${k}` } });
  await x.clic(x.agent, 'fic:fpre:1', { fichiers: Array.from({ length: 5 }, (_, k) => image(`${k}.png`)) });
  assert.equal(x.data.trouve(x.guild.id, 'fic', 1).proofs.length, 10);
  assert.match((await x.clic(x.agent, 'fic:pre:1', { msg })).t, /10 preuves au plus/);
  assert.match((await x.clic(x.agent, 'fic:look:1', { msg })).t, /Seuls les gérants/);
  assert.equal((await x.clic(x.gerant, 'fic:look:1', { msg })).modal.custom_id, 'fic:flook:1');
  await x.clic(x.gerant, 'fic:flook:1', { champs: { t_fiche: 'Banlist de {serveur}', t_sous: '', t_image: '' } });
  assert.equal(x.reg.get(x.guild.id).t_fiche, 'Banlist de {serveur}');

  assert.equal((await x.clic(x.alice, 'psig:qui', { values: [x.bob.id] })).modal.custom_id, `psig:form:${x.bob.id}`);
  x.banAudit(x.alice.id, x.agent, '');
  await x.fiches.surBan({ guild: x.guild, user: x.alice.user });
  assert.equal((await x.clic(x.agent, 'fic:pre:2', { msg: x.dernier(x.fic) })).modal.custom_id, 'fic:fpre:2');
  assert.equal((await x.clic(x.agent, 'fic:rai:2', { msg: x.dernier(x.fic) })).modal.custom_id, 'fic:frai:2');

  await x.dit(chef, 'T?noms signaler balance');
  x.enVocal(x.bob);
  assert.match(await x.dit(x.alice, `T?balance <@${x.bob.id}>`), /envoyé/);
});

test('Tribunal : les réglages passent par le site du manager, et le bot est vendu caché', async () => {
  const manager = copieManager(), x = faux();
  const site = require(path.join(manager, 'utils/botsettings.js')), sub = { id: 7, product: 'Tribunal' };
  x.client.guilds = { cache: new Collection([[x.guild.id, x.guild]]) };
  x.guild.emojis = { cache: new Collection() };
  for (const ch of x.salons.values()) ch.type = ch === x.voc ? 2 : 0;
  const runner = { get: () => x.client, dirOf: () => x.dir };
  assert.ok(site.hasGuildSettings(sub));
  const page = site.getGuildSettings(sub, runner, x.guild.id);
  assert.ok(page.sections.some(s => s.id === 'fiches'));
  await site.applyGuildSettings(sub, runner, x.guild.id, { values: { sig_delai: 12, inv_salons: [x.voc.id], t_image: 'https://x.fr/i.png' } });
  const g = x.reg.get(x.guild.id);
  assert.equal(g.sig_delai, 12); assert.deepEqual(g.inv_salons, [x.voc.id]);
  await assert.rejects(site.applyGuildSettings(sub, runner, x.guild.id, { values: { t_image: 'http://x.fr/i.png' } }), { status: 400 });

  const shop = require(path.join(manager, 'utils/shop.js')), gifts = require(path.join(manager, 'utils/gifts.js'));
  assert.ok(shop.isHiddenProduct('Tribunal') && gifts.NOT_GIFTABLE.has('Tribunal'));
  assert.ok(require(path.join(manager, 'config.js')).prices.Tribunal);
});

test('Tribunal : /ban bannit, puis demande la raison et la preuve jusqu’à ce que la fiche soit complète', async () => {
  const x = faux();
  x.modo = x.membre('modo', { roles: [x.staff], perms: ['BanMembers'] });
  assert.match(await x.dit(x.alice, `T?ban <@${x.bob.id}> pub`), /pas la permission/);
  assert.match(await x.dit(x.modo, `T?ban <@${x.modo.id}>`), /te bannir/);
  assert.match(await x.dit(x.modo, `T?ban <@${x.juge.id}>`), /aussi haut/);
  assert.equal(x.bans.size, 0);
  const t = await x.dit(x.modo, `T?ban <@${x.bob.id}>`);
  assert.ok(x.bans.has(x.bob.id));
  assert.match(t, /est banni[\s\S]*À justifier avant[\s\S]*une raison et au moins une preuve[\s\S]*\[Justifier le ban\]/);
  assert.equal(x.fic.recus.size, 1, 'une seule fiche, pas une deuxième par l’événement du ban');
  const msg = x.dernier(x.fic), rep = x.dernier(x.ici), f = x.data.trouve(x.guild.id, 'fic', 1);
  assert.match(texte(msg), /commande `T\?ban`[\s\S]*à remplir/);
  assert.deepEqual(msg.payload.allowedMentions.users, [x.modo.id]);
  assert.match((await x.clic(x.alice, 'fic:tout:1', { msg: rep })).t, /Seuls l’auteur/);
  assert.equal((await x.clic(x.modo, 'fic:tout:1', { msg: rep })).modal.components.length, 3);
  // La raison seule ne suffit pas, puis la preuve.
  await x.clic(x.modo, 'fic:ftout:1', { msg: rep, champs: { raison: 'Publicité' } });
  assert.match(texte(rep), /À justifier avant[\s\S]*: au moins une preuve/);
  await x.clic(x.modo, 'fic:ftout:1', { msg: rep, champs: { raison: 'Publicité' }, fichiers: [image()] });
  assert.equal(f.proofs.length, 1); assert.equal(msg.la.size, 1);
  assert.match(texte(rep), /Justifiée/);
  assert.doesNotMatch(texte(rep), /\[Justifier le ban\]/);
  await x.clic(x.juge, 'fic:ok:1', { msg });
  assert.match(texte(msg), /\*\*Validé\*\* par/);
  // Tout donné d'un coup : la fiche naît justifiée et les juges sont prévenus.
  await x.dit(x.modo, `T?ban <@${x.alice.id}> spam`, [image('1.png'), image('2.png')]);
  assert.equal(x.data.trouve(x.guild.id, 'fic', 2).proofs.length, 2);
  assert.match(texte(x.dernier(x.fic)), /Fiche n° 2 justifiée/);
  // Sans preuve à temps, le membre est débanni.
  const c = x.membre('carl');
  await x.dit(x.modo, `T?ban ${c.id} test`);
  await x.fiches.echeances(x.guild, Date.now() + 2 * H);
  assert.ok(!x.bans.has(c.id)); assert.ok(x.bans.has(x.alice.id));
});

test('Tribunal : sans salon des fiches, +ban demande quand même la preuve là où il est tapé, sans débannir', async () => {
  const x = faux(), gestion = x.membre('Gestion', { bot: true, roles: [x.bot] });
  x.reg.set(x.guild, 'fic_salon', null);
  x.fiches.voir({ guild: x.guild, channelId: x.ici.id, author: x.agent.user, content: '+ban pub', mentions: { repliedUser: { id: x.bob.id } } });
  x.bans.set(x.bob.id, ''); x.banAudit(x.bob.id, gestion, 'agent : pub');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  const msg = x.dernier(x.ici);
  assert.match(texte(msg), /commande `\+ban` \(bot Gestion\)[\s\S]*Raison tapée dans la commande : pub\n[\s\S]*Aucun salon n’est réglé/);
  assert.deepEqual(msg.payload.allowedMentions.users, [x.agent.id]);
  await x.fiches.echeances(x.guild, Date.now() + 5 * H);
  assert.ok(x.bans.has(x.bob.id));
  await x.clic(x.agent, 'fic:ftout:1', { msg, champs: { raison: 'pub', lien: 'https://exemple.fr/v' } });
  assert.match(texte(x.dernier(x.ici)), /Fiche n° 1 justifiée/);
  // Un ban à la main, sans commande : aucun salon où demander, donc rien.
  const avant = x.envois.length;
  x.banAudit(x.alice.id, x.agent, '');
  await x.fiches.surBan({ guild: x.guild, user: x.alice.user });
  assert.equal(x.envois.length, avant);
});

test('Tribunal : l’auteur qui ne voit pas le salon des fiches est prévenu ailleurs, +bl et le pseudo du journal comptent', async () => {
  const x = faux(), gestion = x.membre('Gestion', { bot: true, roles: [x.bot] });
  x.fic.permissionsFor = m => new PermissionsBitField(m.id === x.agent.id ? [] : PermissionsBitField.All);
  x.fiches.voir({ guild: x.guild, channelId: x.ici.id, author: x.agent.user, content: `+bl <@${x.bob.id}> insultes` });
  x.banAudit(x.bob.id, gestion, 'Blacklist : insultes');
  await x.fiches.surBan({ guild: x.guild, user: x.bob.user });
  assert.match(texte(x.dernier(x.fic)), /commande `\+bl`/);
  const rep = x.dernier(x.ici);
  assert.match(texte(rep), /est banni[\s\S]*\[Justifier le ban\]/);
  assert.deepEqual(rep.payload.allowedMentions.users, [x.agent.id]);
  await x.fiches.echeances(x.guild, Date.now() + 31 * 60000);
  assert.match(texte(x.dernier(x.ici)), /La fiche n° 1 attend/, 'le rappel aussi arrive où il le voit');
  // « / » dont la réponse est cachée : le pseudo écrit dans le journal suffit, et la demande part en privé.
  x.banAudit(x.alice.id, gestion, 'agent : pub');
  await x.fiches.surBan({ guild: x.guild, user: x.alice.user });
  assert.equal(x.data.trouve(x.guild.id, 'fic', 2).by, x.agent.id);
  assert.match(x.mps.at(-1)[1], /attend une raison et une preuve/);
  assert.equal(x.mps.at(-1)[0], x.agent.id);
});
