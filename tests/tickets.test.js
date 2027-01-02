// Les tickets de Gestion, de l'ouverture à la fermeture, sur un serveur imité.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Collection, PermissionFlagsBits: P, PermissionsBitField } = require('discord.js');
const { ROOT, copieBot, copieManager, texte } = require('./outils');

const STAFF = '200000000000000001', AUTRE = '200000000000000002', CAT = '400000000000000001', CAT2 = '400000000000000002', H = 3600_000;
const dort = ms => new Promise(r => setTimeout(r, ms));
const noeuds = p => { const out = [], lire = c => { out.push(c); [...(c.components || []), c.accessory, c.component].filter(Boolean).forEach(lire); }; (p.components || []).forEach(c => lire(c.toJSON ? c.toJSON() : c)); return out; };
const ids = p => noeuds(p).map(c => c.custom_id).filter(Boolean);
const options = (p, id) => noeuds(p).find(c => c.custom_id === id)?.options || [];
const petit = (p, nom) => { assert.ok(noeuds(p).length <= 40, `${nom} : ${noeuds(p).length} composants`); return texte(p); };

function monde(bot = 'Gestion') {
  const dir = copieBot(bot), M = f => require(path.join(dir, 'src', `${f}.js`)), T = M('ticketdata'), run = M('ticketrun');
  const mps = [], crees = [], journal = [];
  let n = 0;
  const role = id => ({ id, name: `r${id.slice(-1)}` });
  const membre = (id, roles = [], admin = false) => ({
    id, user: { id, username: `u${id}`, tag: `u${id}` }, displayName: `U${id}`, permissions: { has: () => admin }, roles: { cache: new Collection(roles.map(r => [r, role(r)])) }, send: async p => { mps.push([id, p]); },
  });
  const droits = list => {
    const cache = new Collection((list || []).map(o => [o.id, { id: o.id, type: /^[24]/.test(o.id) || o.id === 'g' ? 0 : 1, allow: new PermissionsBitField(o.allow || []), deny: new PermissionsBitField(o.deny || []) }]));
    return {
      cache,
      edit: async (id, p) => { const o = cache.get(id) || { id, type: /^[24]/.test(id) ? 0 : 1, allow: new PermissionsBitField(), deny: new PermissionsBitField() }; for (const [k, v] of Object.entries(p)) { o.allow.remove(P[k]); o.deny.remove(P[k]); if (v) o.allow.add(P[k]); else if (v === false) o.deny.add(P[k]); } cache.set(id, o); },
      delete: async id => { cache.delete(id); },
    };
  };
  const client = { user: { id: 'bot' }, guilds: { cache: new Collection() } };
  const salon = o => {
    const c = {
      id: `30000000000000000${++n}`, type: 0, guild, client, envois: [], supprime: false, isTextBased: () => true, permissionOverwrites: droits(o.permissionOverwrites), name: o.name, parentId: o.parent || null, url: 'https://discord.com/channels/g/x',
      send: async p => { const m = { id: `m${c.envois.length}`, channel: c, components: (p.components || []).map(x => ({ toJSON: () => (x.toJSON ? x.toJSON() : x) })), author: { id: 'bot', bot: true }, pin: async () => {}, edit: async q => { m.modif = q; } }; c.envois.push(p); return m; },
      setName: async nom => { c.name = nom; return c; }, setParent: async id => { c.parentId = id; }, delete: async () => { c.supprime = true; guild.channels.cache.delete(c.id); },
      messages: { fetch: async q => (typeof q === 'string' ? null : new Collection()) },
    };
    guild.channels.cache.set(c.id, c);
    return c;
  };
  const guild = {
    id: 'g', name: 'Mon serveur', client, roles: { cache: new Collection([STAFF, AUTRE].map(r => [r, role(r)])) },
    channels: { cache: new Collection([CAT, CAT2].map(id => [id, { id, type: 4 }])), create: async o => { const c = salon(o); crees.push(c); return c; } },
    members: { me: { id: 'bot' }, cache: new Collection(), fetch: async id => guild.members.cache.get(id) || null },
  };
  client.guilds.cache.set('g', guild);
  const gens = { lea: membre('9'), tom: membre('8', [STAFF]), max: membre('7', [AUTRE]), chef: membre('1', [], true), zoe: membre('6') };
  for (const m of Object.values(gens)) guild.members.cache.set(m.id, m);
  const logs = salon({ name: 'logs' });
  const d = T.get('g');
  const type = plus => { const o = { ...T.newOption(), id: `t${d.options.length}`, accessRoles: [STAFF], logChannel: logs.id, ...plus }; d.options.push(o); return o; };
  // Un clic, un choix (values) ou un formulaire rempli (champs).
  async function clic(qui, customId, { channel = logs, values, champs, message } = {}) {
    const vu = { dit: null, modal: null, maj: null, suite: null };
    const i = {
      customId, values, guild, channel, channelId: channel.id, client, member: qui, user: { ...qui.user }, deferred: false, replied: false,
      message: message || { id: 'mess', components: [], flags: { has: () => true }, edit: async () => {} },
      fields: champs && { getTextInputValue: k => { if (champs[k] === undefined) throw new Error('champ absent'); return champs[k]; }, getStringSelectValues: k => { if (!champs[k]) throw new Error('champ absent'); return [champs[k]]; } },
      isButton: () => !values && !champs, isModalSubmit: () => Boolean(champs), isStringSelectMenu: () => Boolean(values),
      deferReply: async () => { i.deferred = true; }, editReply: async p => { vu.dit = p; }, reply: async p => { vu.dit = p; }, update: async p => { vu.maj = p; }, followUp: async p => { vu.suite = p; }, showModal: async m => { vu.modal = m.toJSON(); },
    };
    await run.onInteraction(i);
    await dort(5);
    return vu;
  }
  const parle = (qui, channel, content = 'salut') => run.onMessage({ guild, channel, channelId: channel.id, member: qui, author: { id: qui.id, bot: false }, content, delete: async () => {} });
  const commande = async (qui, cmd, args = [], channel = logs) => { const avant = channel.envois.length; await run.onCommand({ guild, channel, member: qui, author: qui.user }, cmd, args); return channel.envois.slice(avant); };
  return { M, T, run, d, guild, client, gens, type, clic, parle, commande, crees, mps, logs };
}

test('tickets : questions à l’ouverture, numéro, et le membre a son ticket avant le journal', async () => {
  const w = monde(), { lea } = w.gens;
  w.type({ name: 'ticket-(numero)', motifs: ['Achat', 'Autre'], questions: [{ label: 'Ton pseudo en jeu', long: false, need: true }, { label: 'Explique', long: true, need: false }], openMessage: 'x'.repeat(2000) });
  let vu = await w.clic(lea, 'tk_open_select', { values: ['t0'] });
  const champs = vu.modal.components;
  assert.deepEqual(champs.map(c => c.label), ['Motif', 'Ton pseudo en jeu', 'Explique']);
  assert.deepEqual(champs.slice(1).map(c => [c.component.style, c.component.required]), [[1, true], [2, false]]);
  vu = await w.clic(lea, vu.modal.custom_id, { champs: { motif: 'Achat', q0: 'LeaDu33', q1: `# gros titre ${'y'.repeat(990)}` } });
  const c = w.crees[0], p = c.envois[0];
  assert.equal(c.name, 'ticket-0001');
  assert.match(petit(vu.dit, 'réponse'), new RegExp(`ouvert : <#${c.id}>[^]*Aller au ticket`));
  const dit = petit(p, 'ticket');
  assert.match(dit, /Motif :\*\* Achat/); assert.match(dit, /\*\*Ton pseudo en jeu\*\*\nLeaDu33/); assert.match(dit, /\\# gros titre/);
  assert.ok(noeuds(p).filter(x => x.type === 10).reduce((n, x) => n + x.content.length, 0) <= 4000);
  assert.deepEqual(ids(p), ['tk_close', 'tk_claim', 'tk_gerer']);
  const encore = await w.clic(lea, 'tk_open:t0');
  assert.equal(encore.modal, null, 'pas de formulaire pour rien'); assert.match(texte(encore.dit), /déjà un ticket ouvert/);
  // Un seul ticket à la fois, puis deux si le serveur le permet ; une ouverture sans questions passe directement.
  w.type({ name: 'ticket-(number)' });
  assert.match(texte((await w.clic(lea, 'tk_open:t1')).dit), /déjà un ticket ouvert/);
  w.d.settings.maxOpen = 2;
  await w.clic(lea, 'tk_open:t1');
  assert.equal(w.crees[1].name, 'ticket-0002');
  assert.match(texte((await w.clic(lea, 'tk_open:t1')).dit), /déjà 2 tickets ouverts/);
});

test('tickets : une catégorie pleine ne bloque pas l’ouverture', async () => {
  const w = monde();
  w.type({ category: CAT }); w.d.settings.defaultCategory = CAT2;
  for (let k = 0; k < 50; k++) w.guild.channels.cache.set(`p${k}`, { id: `p${k}`, parentId: CAT });
  await w.clic(w.gens.lea, 'tk_open:t0');
  assert.equal(w.crees[0].parentId, CAT2);
});

test('tickets : menu « Gérer » réservé à l’équipe (réponses, membres, nom, type)', async () => {
  const w = monde(), { lea, tom, max, zoe } = w.gens;
  w.type({ text: 'Support' }); w.type({ text: 'Achat', accessRoles: [AUTRE], mentionRoles: [AUTRE], category: CAT2 });
  w.d.settings.replies = [{ name: 'Preuve', text: 'Bonjour (membre), moi c’est (staff) de (serveur). # pas un titre' }];
  await w.clic(lea, 'tk_open:t0');
  const channel = w.crees[0], t = w.d.tickets[channel.id], va = (qui, id, o) => w.clic(qui, id, { channel, ...o });
  assert.deepEqual(options(channel.envois[0], 'tk_gerer').map(o => o.value), ['reponse', 'regle', 'renommer', 'ajouter', 'retirer', 'type', 'copie']);
  assert.match(texte((await va(lea, 'tk_gerer', { values: ['renommer'] })).dit), /réservé à l’équipe/);
  for (const [id, o] of [['tk_rep', { values: ['0'] }], ['tk_add', { values: ['6'] }], ['tk_type', { values: ['t1'] }], ['tk_m_nom', { champs: { nom: 'pris' } }]]) assert.match(texte((await va(lea, id, o)).dit), /réservé à l’équipe/, id);

  assert.ok(ids((await va(tom, 'tk_gerer', { values: ['reponse'] })).dit).includes('tk_rep'));
  await va(tom, 'tk_rep', { values: ['0'] });
  assert.match(texte(channel.envois.at(-1)), /Bonjour <@9>, moi c’est <@8> de Mon serveur/);
  assert.equal(t.first.by, '8'); assert.equal(t.last, 'staff');

  assert.equal((await va(tom, 'tk_gerer', { values: ['renommer'] })).modal.custom_id, 'tk_m_nom');
  await va(tom, 'tk_m_nom', { champs: { nom: 'urgent' } }); assert.equal(channel.name, 'urgent');
  assert.match(texte((await va(tom, 'tk_gerer', { values: ['retirer'] })).dit), /Personne n’a été ajouté/);
  await va(tom, 'tk_add', { values: ['6'] });
  assert.ok(channel.permissionOverwrites.cache.get('6').allow.has(P.SendMessages));
  assert.deepEqual(options((await va(tom, 'tk_gerer', { values: ['retirer'] })).dit, 'tk_del').map(o => [o.value, o.label]), [['6', 'U6']]);
  await va(tom, 'tk_del', { values: ['9'] }); assert.ok(channel.permissionOverwrites.cache.has('9'), 'l’auteur ne se retire pas');
  await va(tom, 'tk_del', { values: ['6'] }); assert.ok(!channel.permissionOverwrites.cache.has('6'));
  assert.equal((await va(tom, 'tk_gerer', { values: ['copie'] })).dit.files[0].name, `transcript-${channel.id}.html`);

  await va(tom, 'tk_type', { values: ['t1'] });
  assert.equal(t.optionId, 't1'); assert.equal(channel.parentId, CAT2);
  assert.ok(!channel.permissionOverwrites.cache.has(STAFF) && channel.permissionOverwrites.cache.get(AUTRE).allow.has(P.ViewChannel));
  assert.match(texte(channel.envois.at(-1)), new RegExp(`<@&${AUTRE}>[^]*Ticket transmis`));
  // L'ancienne équipe n'a plus la main, la nouvelle l'a.
  assert.match(texte((await va(tom, 'tk_gerer', { values: ['regle'] })).dit), /réservé à l’équipe/);
  assert.match(texte((await va(max, 'tk_gerer', { values: ['regle'] })).dit), /demandé au membre/);
  assert.deepEqual(ids(channel.envois.at(-1)), ['tk_ok', 'tk_non']);
  assert.match(texte((await va(zoe, 'tk_ok')).dit), /Seul l’auteur/);
  assert.match(texte((await va(lea, 'tk_non')).maj), /encore besoin/); assert.equal(t.last, 'membre');
  assert.match(texte((await va(lea, 'tk_ok')).maj), /c’est réglé/); assert.equal(t.closed, true);
});

test('tickets : prise en charge en un seul envoi, et le bouton change de sens', async () => {
  const w = monde(), { lea, tom } = w.gens;
  w.type(); await w.clic(lea, 'tk_open:t0');
  const channel = w.crees[0], message = { id: 'm0', components: channel.envois[0].components.map(c => ({ toJSON: () => structuredClone(c.toJSON()) })) };
  assert.match(texte((await w.clic(lea, 'tk_claim', { channel, message })).dit), /propre ticket/);
  const vu = await w.clic(tom, 'tk_claim', { channel, message });
  assert.match(texte(vu.maj), /\[Ne plus prendre en charge\]/); assert.equal(vu.dit, null);
  assert.equal(w.d.tickets[channel.id].claimedBy, '8');
  assert.match(texte((await w.clic(tom, 'tk_claim', { channel, message })).maj), /\[Prendre en charge\]/);
  assert.equal(w.d.tickets[channel.id].claimedBy, null);
});

test('tickets : membre qui ne répond plus relancé, puis fermé ; sa réponse arrête tout', async () => {
  const w = monde(), { lea, tom } = w.gens, plus = w.M('ticketplus');
  w.type(); await w.clic(lea, 'tk_open:t0');
  const channel = w.crees[0], t = w.d.tickets[channel.id], passe = async () => { const n = channel.envois.length; await plus.relancer(w.client); await dort(5); return channel.envois.slice(n).map(texte).join('\n'); };
  await w.parle(tom, channel); t.lastAt -= 30 * H;
  assert.equal(await passe(), '', 'rien tant que ce n’est pas réglé');
  Object.assign(w.d.settings, { remindHours: 24, closeHours: 12 });
  assert.match(await passe(), /<@9>[^]*C’est réglé \?[^]*se ferme <t:/);
  assert.equal(await passe(), '', 'relancé une seule fois');
  await w.parle(lea, channel, 'me revoilà'); assert.equal(t.remindedAt, null);
  t.lastAt -= 50 * H; assert.equal(await passe(), '', 'c’est à l’équipe de répondre');
  await w.parle(tom, channel); t.lastAt -= 25 * H; await passe(); t.remindedAt -= 13 * H;
  assert.match(await passe(), /Ticket fermé[^]*ne répond plus/); assert.equal(t.closed, true);
});

test('tickets : MP au membre absent, pas à chaque message', async () => {
  const w = monde(), { lea, tom } = w.gens;
  w.type(); await w.clic(lea, 'tk_open:t0');
  const channel = w.crees[0], t = w.d.tickets[channel.id];
  w.d.settings.dmReply = true;
  await w.parle(tom, channel); await dort(5); assert.equal(w.mps.length, 0, 'il vient d’écrire');
  t.memberAt -= H; await w.parle(tom, channel); await w.parle(tom, channel); await dort(5);
  assert.equal(w.mps.length, 1); assert.match(texte(w.mps[0][1]), /On t’a répondu[^]*Aller au ticket/);
});

test('tickets : fermeture, journal complet, liste et statistiques', async () => {
  const w = monde(), { lea, tom, max, chef, zoe } = w.gens;
  w.type({ text: 'Support' });
  await w.clic(lea, 'tk_open:t0'); await w.clic(zoe, 'tk_open:t0');
  const [a, b] = w.crees, t = w.d.tickets[a.id];
  t.createdAt -= 2 * H; await w.parle(tom, a); t.first.at = t.createdAt + 10 * 60_000;
  let [p] = await w.commande(tom, 'ticketlist');
  assert.match(petit(p, 'liste'), new RegExp(`2 tickets, dont 1 attend une réponse[^]*<#${b.id}>[^]*attend une réponse[^]*<#${a.id}>[^]*répondu`));
  assert.deepEqual(await w.commande(lea, 'ticketlist'), [], 'un membre ne voit rien');
  await w.clic(tom, 'tk_m_close', { channel: a, champs: { reason: 'Réglé' } }); await dort(10);
  assert.match(texte(a.envois.at(-1)), /Ticket fermé[^]*Réglé/);
  assert.match(w.logs.envois.map(texte).join('\n'), /Durée :\*\* 2 h, première réponse en 10 min/);
  assert.ok(a.permissionOverwrites.cache.get('9').deny.has(P.ViewChannel));
  w.d.stars['8'] = [5, 4];
  [p] = await w.commande(chef, 'ticketstats');
  assert.match(petit(p, 'stats'), /Ouverts en ce moment :\*\* 1, dont 1 sans réponse[^]*Fermés :\*\* 1[^]*Première réponse :\*\* 10 min[^]*1\. <@8> : 1 ticket, première réponse en 10 min, note 4,5\/5/);
  const id = ids(p)[0];
  assert.match(texte((await w.clic(max, id, { values: ['7'] })).dit), /Ouvre ta propre liste/);
  assert.match(texte((await w.clic(chef, id, { values: ['7'] })).maj), /7 derniers jours/);
  // Rouvert puis refermé : un seul ticket compté.
  await w.clic(tom, 'tk_reopen', { channel: a, message: { delete: async () => {} } }); assert.equal(t.closed, false);
  await w.commande(tom, 'close', [], a); await dort(10);
  assert.equal(w.d.history.length, 1);
  // Supprimé dès la fermeture, après le journal.
  w.d.settings.autoDelete = true; const avant = w.logs.envois.length;
  await w.commande(tom, 'close', [], b); await dort(10);
  assert.ok(!w.d.tickets[b.id] && w.logs.envois.length > avant);
});

test('tickets : réponses toutes faites et questions se règlent sur Discord et sur le site', async () => {
  const w = monde(), tk = w.M('tickets'), message = { id: 'panneau' };
  const va = async (a, { values, champs } = {}) => {
    const vu = {};
    await tk.onInteraction({
      customId: `tkb_${a}:1`, values, guild: { ...w.guild, members: { me: { permissions: { has: () => true } } } }, member: w.gens.chef, user: { id: '1' }, message,
      fields: champs && { getTextInputValue: k => champs[k] ?? '', getRadioGroup: k => champs[k] },
      isButton: () => !values && !champs, isModalSubmit: () => Boolean(champs), isStringSelectMenu: () => Boolean(values), isChannelSelectMenu: () => false, isRoleSelectMenu: () => false, isMessageComponent: () => true,
      update: async p => { vu.p = p; }, reply: async p => { vu.non = p; }, showModal: async m => { vu.modal = m.toJSON(); },
    });
    return vu;
  };
  petit((await va('settings')).p, 'fonctionnement');
  await va('remind', { values: ['24'] }); petit((await va('closeh', { values: ['48'] })).p, 'relance');
  await va('maxopen', { values: ['3'] });
  assert.deepEqual([w.d.settings.remindHours, w.d.settings.closeHours, w.d.settings.maxOpen], [24, 48, 3]);
  assert.match(texte((await va('replies')).p), /Aucune pour l’instant/);
  const f = (await va('radd')).modal; assert.match(f.custom_id, /^tkb_m_reply:1$/);
  for (let k = 0; k < 25; k++) await va('m_reply', { champs: { name: `Réponse ${k}`, text: 'z'.repeat(1500) } });
  assert.match(texte((await va('m_reply', { champs: { name: 'trop', text: 'x' } })).non), /25 réponses/);
  petit((await va('replies')).p, 'réponses pleines');
  assert.equal((await va('rpick', { values: ['3'] })).modal.custom_id, 'tkb_m_reply3:1');
  await va('m_reply3', { champs: { name: 'Changée', text: 'neuf' } }); assert.equal(w.d.settings.replies[3].name, 'Changée');
  await va('m_reply0', { champs: { name: '', text: '' } }); assert.equal(w.d.settings.replies.length, 24);
  await va('addopt'); await va('otab', { values: ['form'] });
  for (const q of ['Pseudo', 'Problème', 'Preuve', 'Date']) await va('m_oq', { champs: { text: q, size: q === 'Pseudo' ? 'short' : 'long', need: q === 'Date' ? 'no' : 'yes' } });
  assert.match(texte((await va('m_oq', { champs: { text: 'Cinq', size: 'long', need: 'yes' } })).non), /4 questions/);
  petit((await va('oqdel', { values: ['1'] })).p, 'questions'); await va('osave');
  assert.deepEqual(w.d.options[0].questions.map(q => [q.label, q.long, q.need]), [['Pseudo', false, true], ['Preuve', true, true], ['Date', true, false]]);

  // Sur le site : mêmes réglages, et une question gardée garde sa longueur.
  const x = require(path.join(copieManager(), 'utils/gestionextras.js')), m = { store: w.M('store'), ticketdata: w.T, tickets: tk };
  assert.ok(x, ROOT);
  const champs = x.sections(m, w.guild).flatMap(s => s.fields), champ = k => champs.find(c => c.key === k);
  assert.deepEqual([champ('tk.set.remindHours').value, champ('tk.set.maxOpen').value, champ('tk.set.replies').value.length], ['24', '3', 24]);
  assert.deepEqual(champ('tk.options').value[0].questions, ['Pseudo', 'Preuve', 'Date']);
  const { _id, ...garde } = champ('tk.options').value[0];
  await x.save(m, w.guild, { 'tk.set.remindHours': '48', 'tk.set.maxOpen': '2', 'tk.set.dmReply': true, 'tk.set.replies': [{ name: 'Une', text: 'seule' }], 'tk.options': [{ _id, ...garde, questions: ['Pseudo', 'Nouvelle'] }] });
  const d = w.T.get('g');
  assert.deepEqual([d.settings.remindHours, d.settings.maxOpen, d.settings.dmReply, d.settings.replies], [48, 2, true, [{ name: 'Une', text: 'seule' }]]);
  assert.deepEqual(d.options[0].questions, [{ label: 'Pseudo', long: false, need: true }, { label: 'Nouvelle', long: true, need: true }]);

  // La version publique et la V4 n'ont pas ces réglages : rien de plus ne s'affiche chez elles.
  for (const bot of ['Gestion publique', 'Gestion V4']) {
    const dir = copieBot(bot), N = f => require(path.join(dir, 'src', `${f}.js`)), autre = { store: N('store'), ticketdata: N('ticketdata'), tickets: N('tickets') };
    autre.ticketdata.get('g');
    const cles = x.sections(autre, w.guild).flatMap(s => s.fields).map(c => c.key);
    assert.ok(cles.includes('tk.options')); assert.ok(!cles.includes('tk.set.replies') && !cles.includes('tk.set.remindHours'), bot);
  }
});

test('Gestion : un emoji entre accents graves reste tel quel, ailleurs il devient celui du bot', async () => {
  for (const bot of ['Gestion', 'Gestion publique', 'Gestion V4']) {
    const envois = [], e = name => ({ id: '123', name, toString: () => `<:${name}:123>` });
    const client = { rest: { request: async o => { envois.push(o.body); } }, token: null, application: { emojis: { fetch: async () => [], create: async ({ name }) => e(name) } } };
    const log = console.log; console.log = () => {};
    try { await require(path.join(copieBot(bot), 'src/appemojis.js')).install(client); } finally { console.log = log; }
    await client.rest.request({ fullRoute: '/channels/1/messages', body: { content: 'Ticket 🔒 `🔒 · lea` fini 🔒 ```\n🔒\n``` seul ` 🔒' } });
    const dit = envois[0].content;
    assert.match(dit, /`🔒 · lea`/, bot); assert.match(dit, /```\n🔒\n```/, bot);
    assert.equal(dit.match(/<:gl_\w+:123>/g)?.length, 3, `${bot} : ${dit}`);
  }
});
