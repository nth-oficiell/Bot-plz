// Mentionner un bot Gestion : il répond avec l'IA du manager.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { copieBot, copieManager, texte } = require('./outils');

for (const bot of ['Gestion', 'Gestion publique']) test(`${bot} : mentionné, il répond avec l’IA`, async t => {
  const dir = copieBot(bot), M = f => require(path.join(dir, 'src', `${f}.js`)), ping = M('iaping'), recu = [], dits = [];
  t.after(() => { delete globalThis.__glowAI; });
  let reponse = 'Va voir [ici](https://x.example) ou discord.gg/autre @everyone', on = true, n = 0;
  globalThis.__glowAI = { ready: () => on, chat: async o => { recu.push(o); if (reponse instanceof Error) throw reponse; return reponse; } };
  const client = { user: { id: '99', username: 'Glow' } };
  const dit = async (content, { auteur = `a${n++}`, ref, botte } = {}) => {
    const avant = dits.length;
    const pris = await ping.onMessage({ content, cleanContent: content.replace(/<@!?99>/g, '@Glow'), client, author: { id: auteur, username: auteur, bot: !!botte }, member: { displayName: 'Léa' }, reference: ref && { messageId: ref },
      guild: { id: 'g', name: 'Nova', members: { me: { displayName: 'Glow' } } }, channel: { id: 'c', sendTyping: async () => {} }, reply: async p => { dits.push(p); return { id: `r${dits.length}` }; } });
    return { pris, t: dits.slice(avant).map(texte).join('\n') };
  };
  const prefix = M('owner').guildPrefix('g');

  const un = await dit('<@99> comment ouvrir un ticket ?', { auteur: 'lea' });
  assert.match(un.t, /\[ici\] \(https:\/\/x\.example\) ou \(lien retiré\)/);
  assert.deepEqual(dits[0].allowedMentions, { parse: [], repliedUser: true });
  assert.equal(recu[0].messages[0].content, 'comment ouvrir un ticket ?');
  assert.match(recu[0].system, /« Nova »[^]*Léa/); assert.ok(recu[0].system.includes(`\n${prefix}ticket`), 'les vraies commandes sont données');

  // Répondre au bot continue la conversation ; le reste du salon ne part jamais.
  await dit('et pour le fermer ?', { auteur: 'lea', ref: 'r1' });
  assert.deepEqual(recu[1].messages.map(m => m.role), ['user', 'assistant', 'user']);
  for (const [c, o] of [['salut tout le monde'], [`${prefix}ban <@99>`], ['<@99> salut', { botte: true }], ['merci', { ref: 'autre' }]]) assert.equal((await dit(c, o)).pris, false, c);
  assert.equal(recu.length, 2);

  assert.match((await dit('<@99>')).t, new RegExp(`préfixe ici est \`\\${prefix}\``)); assert.equal(recu.length, 2);
  reponse = Object.assign(new Error('L’IA refuse la clé.'), { ia: true }); assert.match((await dit('<@99> allo')).t, /pas à te répondre[^]*refuse la clé/);
  reponse = Object.assign(new Error('http://secret')); const log = console.error; console.error = () => {};
  try { assert.ok(!/secret/.test((await dit('<@99> allo')).t)); } finally { console.error = log; }
  reponse = 'ok'; on = false; assert.match((await dit('<@99> allo')).t, /préfixe/); on = true;

  // Aucune limite : chaque message a sa réponse, même collés.
  const tout = await Promise.all(Array.from({ length: 30 }, () => dit('<@99> coucou', { auteur: 'lea' }))); assert.ok(tout.every(x => x.pris)); assert.equal(dits.slice(-30).filter(p => texte(p) === 'ok').length, 30);

  // Le prompt : celui du manager, puis celui du serveur, puis retour.
  const sys = async () => { await dit('<@99> coucou'); return recu.at(-1).system; };
  assert.match(await sys(), /ton naturel et sympa/);
  globalThis.__glowAI.prompt = () => 'Parle comme un pirate.'; assert.match(await sys(), /pirate/);
  const bouton = async (customId, champ, droit = true) => { const vu = {}; await ping.onInteraction({ customId, guildId: 'g', memberPermissions: { has: () => droit }, fields: { getTextInputValue: () => champ }, showModal: async x => { vu.modal = x.toJSON(); }, update: async p => { vu.t = texte(p); }, reply: async p => { vu.t = texte(p); } }); return vu; };
  assert.match((await bouton('iap_save', 'x', false)).t, /Gérer le serveur/);
  assert.equal((await bouton('iap_edit')).modal.custom_id, 'iap_save');
  assert.match((await bouton('iap_save', 'Parle comme un roi.')).t, /de ce serveur[^]*un roi/);
  const s2 = await sys(); assert.match(s2, /un roi/); assert.ok(!/pirate/.test(s2)); assert.match(s2, /tu ne peux que discuter/);
  await dit('<@99> suite', { auteur: 'lea' }); assert.equal(recu.at(-1).messages.length, 1, 'nouveau prompt, conversation neuve');
  await bouton('iap_reset'); assert.match(await sys(), /pirate/);

  // Coupé avec +ia ou sur le site.
  const regle = async (etat, droit = true) => { let p; await ping.commande({ guildId: 'g', memberPermissions: { has: () => droit }, options: { getString: () => etat }, reply: async x => { p = x; } }); return texte(p); };
  assert.match(await regle('off', false), /Gérer le serveur/); assert.ok(ping.actif('g'));
  assert.match(await regle('off'), /ne réponds pas/); assert.equal((await dit('<@99> allo')).pris, false);
  const x = require(path.join(copieManager(), 'utils/gestionextras.js')), m = { store: M('store'), iaping: ping };
  assert.equal(x.sections(m, { id: 'g', channels: { cache: new Map() }, roles: { cache: new Map() } }).find(s => s.id === 'iaping').fields[0].value, false);
  await x.save(m, { id: 'g' }, { 'iaping.on': true, 'iaping.prompt': 'Du site.' }); assert.ok(ping.actif('g')); assert.match(await sys(), /Du site/);
});

test('+mutelist et +warnlist : la liste est lisible, sans barres obliques en trop', async () => {
  for (const bot of ['Gestion', 'Gestion publique']) {
    const dir = copieBot(bot), cat = require(path.join(dir, 'src/slash/catalog-warnlist.js')), def = (cat.defs || cat).mutelist;
    const { Collection } = require('discord.js'), role = { id: '5', name: 'Muet', toString: () => '<@&5>' };
    const m = (id, muet) => ({ id, user: { id, username: `u${id}`, tag: `u${id}` }, roles: { cache: new Collection(muet ? [['5', role]] : []) }, toString: () => `<@${id}>` });
    const gens = new Collection([['1', m('1', true)], ['2', m('2', false)], ['3', m('3', true)]]), dits = [];
    const chef = { ...m('9'), permissions: { has: () => true } };
    await def.execute({ guildId: 'g', guild: { id: 'g', ownerId: '9', roles: { cache: new Collection([['5', role]]) }, members: { cache: gens, fetch: async () => gens } }, member: chef, memberPermissions: { has: () => true }, user: { id: '9' }, client: { user: { id: '99' } }, options: {}, reply: async p => { dits.push(p); } });
    const t = texte(dits[0]);
    assert.match(t, /Membres muets : 2\*\* \(rôle <@&5>\)\n- <@1> \(`u1`\)\n- <@3>/); assert.ok(!t.includes('\\'));
  }
});
