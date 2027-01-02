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
  assert.equal((await dit('<@99> et vite', { auteur: 'lea' })).t, '', 'pas deux demandes collées');

  // Répondre au bot continue la conversation ; le reste du salon ne part jamais.
  const vraie = Date.now; Date.now = () => vraie() + 5000;
  try { await dit('et pour le fermer ?', { auteur: 'lea', ref: 'r1' }); } finally { Date.now = vraie; }
  assert.deepEqual(recu[1].messages.map(m => m.role), ['user', 'assistant', 'user']);
  for (const [c, o] of [['salut tout le monde'], [`${prefix}ban <@99>`], ['<@99> salut', { botte: true }], ['merci', { ref: 'autre' }]]) assert.equal((await dit(c, o)).pris, false, c);
  assert.equal(recu.length, 2);

  assert.match((await dit('<@99>')).t, new RegExp(`préfixe ici est \`\\${prefix}\``)); assert.equal(recu.length, 2);
  reponse = Object.assign(new Error('L’IA refuse la clé.'), { ia: true }); assert.match((await dit('<@99> allo')).t, /pas à te répondre[^]*refuse la clé/);
  reponse = Object.assign(new Error('http://secret')); const log = console.error; console.error = () => {};
  try { assert.ok(!/secret/.test((await dit('<@99> allo')).t)); } finally { console.error = log; }
  reponse = 'ok'; on = false; assert.match((await dit('<@99> allo')).t, /préfixe/); on = true;

  // Trop de monde à la fois : dit une seule fois.
  const tout = []; for (let k = 0; k < 20; k++) tout.push((await dit('<@99> coucou')).t);
  assert.equal(tout.filter(x => /beaucoup/.test(x)).length, 1); assert.equal(tout.at(-1), '');

  // Coupé avec +ia ou sur le site.
  const regle = async (etat, droit = true) => { let p; await ping.commande({ guildId: 'g', memberPermissions: { has: () => droit }, options: { getString: () => etat }, reply: async x => { p = x; } }); return texte(p); };
  assert.match(await regle('off', false), /Gérer le serveur/); assert.ok(ping.actif('g'));
  assert.match(await regle('off'), /ne réponds pas/); assert.equal((await dit('<@99> allo')).pris, false);
  const x = require(path.join(copieManager(), 'utils/gestionextras.js')), m = { store: M('store'), iaping: ping };
  assert.equal(x.sections(m, { id: 'g', channels: { cache: new Map() }, roles: { cache: new Map() } }).find(s => s.id === 'iaping').fields[0].value, false);
  await x.save(m, { id: 'g' }, { 'iaping.on': true }); assert.ok(ping.actif('g'));
});
