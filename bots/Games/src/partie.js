// Le déroulement des parties : une seule à la fois par salon, les indices, la fin, et le rythme des parties automatiques.
// Une seule horloge (tick, chaque seconde) fait tout avancer : rien à annuler quand une partie s'arrête.
const { GatewayIntentBits, PermissionFlagsBits: P } = require('discord.js');
const kit = require('./kit');
const jeux = require('./jeux');
const image = require('./image');
const reglages = require('./reglages');
const points = require('./points');
const questions = require('./questions');
const { right } = require('./reponses');
const store = require('./store').open('parties.json');
const lancees = require('./store').open('rythme.json'); // salon -> heure de la dernière partie, pour garder le rythme après un redémarrage

const horloge = { now: () => Date.now() };
const parties = new Map(); // salon -> { gid, cid, q, start, ready, hints }
const rythme = new Map(); // salon -> { next, msgs, gens } depuis la dernière partie, et vides : les parties de suite sans aucun message
const soucis = new Map(); // salon -> ce qui a empêché la dernière partie

const brut = fn => (globalThis.__glowBrut ? globalThis.__glowBrut(fn) : fn());
// Les textes écrits par quelqu'un (question du serveur, réglages) partent sans icône ajoutée.
const send = (channel, payload, raw) => (raw ? brut(() => channel.send(payload)) : channel.send(payload));
const text = (guild, key) => {
  const g = reglages.get(guild.id), t = g[key] || reglages.FIELDS[key].def;
  return kit.clean(String(t).replace(/\{serveur\}/g, () => guild.name).replace(/\{mot\}/g, () => word(g)), 200);
};
const word = g => String(g.mot || '').trim().replace(/^\/+/, '');
const foot = guild => `${text(guild, 'nom')} · ${text(guild, 'bas')}`;
const pts = n => `${kit.nf(n)} ${Math.abs(n) > 1 ? 'pts' : 'pt'}`;
const value = (g, level) => g[['', 'facile', 'moyen', 'difficile'][level]];

// ---------- La question ----------
async function card(guild, q) {
  const g = reglages.get(guild.id), n = value(g, q.level);
  if (q.mot) {
    const data = await image.question({ guild, jeu: q.jeu, mot: q.mot, consigne: g.consigne || q.consigne, level: jeux.LEVELS[q.level], points: n, nom: text(guild, 'nom') });
    return kit.fiche({ parts: [{ images: ['attachment://question.png'] }], files: [{ name: 'question.png', data }] });
  }
  return kit.fiche({
    title: jeux.name(q.jeu),
    parts: [q.flag ? `# ${q.flag}\n${q.texte}` : q.perso ? kit.clean(q.texte, 300) : q.texte],
    foot: `${jeux.LEVELS[q.level]} · +${pts(n)} · ${foot(guild)}`,
  });
}
const pick = (guild, wanted) => jeux.draw(guild.id, reglages.get(guild.id), questions.list(guild.id), wanted);
const wait = g => (g.min + Math.random() * Math.max(0, g.max - g.min)) * 60000;
const pace = cid => {
  if (!rythme.has(cid)) rythme.set(cid, { next: 0, msgs: 0, gens: new Set(), vides: 0 });
  return rythme.get(cid);
};
// L'attente se compte depuis le début de la dernière partie : « toutes les 30 minutes » tombe juste.
const SOUFFLE = 15000;
const suivante = (g, cid, now) => { const last = lancees.all()[cid]; return last ? Math.max(now + SOUFFLE, last + wait(g)) : now + wait(g); };
// La partie est finie : le salon repart de zéro.
function after(p, guild) {
  parties.delete(p.cid);
  delete store.all()[p.cid]; store.save();
  const vides = p.vu ? 0 : (rythme.get(p.cid)?.vides || 0) + (p.ready ? 1 : 0);
  rythme.set(p.cid, { next: suivante(reglages.get(guild.id), p.cid, horloge.now()), msgs: 0, gens: new Set(), vides });
}
// Lance une partie. Renvoie une phrase si ça n'a pas marché.
async function start(channel, wanted) {
  const guild = channel.guild;
  if (parties.has(channel.id)) return 'Une partie est déjà en cours dans ce salon.';
  const q = pick(guild, wanted);
  if (!q) return 'Aucun jeu à lancer : active un jeu dans les réglages, ou ajoute une question.';
  const p = { gid: guild.id, cid: channel.id, q, start: horloge.now(), ready: false, hints: 0 };
  parties.set(channel.id, p); // pris tout de suite : une seule partie par salon
  try {
    const payload = await card(guild, q);
    if (parties.get(p.cid) !== p) return null; // arrêtée pendant le dessin
    await send(channel, payload, q.perso || q.flag);
    Object.assign(p, { start: horloge.now(), ready: true });
    store.all()[p.cid] = p.gid; store.save();
    lancees.all()[p.cid] = p.start; lancees.save();
    soucis.delete(p.cid);
    return null;
  } catch (e) {
    console.error('[games] partie', e.message);
    lancees.all()[p.cid] = p.start; lancees.save(); // pas de nouvel essai chaque seconde
    after(p, guild);
    const why = globalThis.__glowWhy?.(e) || 'Je n’arrive pas à écrire dans ce salon : vérifie mes permissions (envoyer des messages et des fichiers).';
    soucis.set(p.cid, why);
    return why;
  }
}
const answer = p => `**Réponse :** ${p.q.perso ? kit.clean(p.q.r, 200) : p.q.r}`;
async function end(p, channel, title, why) {
  const guild = channel.guild;
  after(p, guild);
  await send(channel, kit.fiche({ title, parts: [`${why}\n${answer(p)}`], foot: foot(guild) }), p.q.perso).catch(e => console.error('[games] fin', e.message));
}
async function stop(channel) {
  const p = parties.get(channel.id);
  if (!p) return false;
  await end(p, channel, 'Partie arrêtée', 'La partie a été arrêtée.');
  return true;
}

// ---------- Les réponses ----------
// Le statut personnalisé contient-il « /mot » ? Sans présence (invisible, intent coupé) : non.
const hasPresence = client => client.options?.intents?.has?.(GatewayIntentBits.GuildPresences) !== false;
function status(guild, member) {
  const m = word(reglages.get(guild.id)).toLowerCase();
  if (!m) return false;
  const custom = (member?.presence || guild.presences?.cache?.get(member?.id))?.activities?.find(a => a.type === 4);
  return String(custom?.state || '').toLowerCase().includes(`/${m}`);
}
async function answerFrom(message, client) {
  const guild = message.guild, cid = message.channel?.id, uid = message.author?.id;
  if (!guild || message.author?.bot || !cid) return false;
  const g = reglages.get(guild.id), p = parties.get(cid);
  if (!p) {
    if (g.salons.includes(cid)) { const r = pace(cid); r.msgs++; r.gens.add(uid); r.vides = 0; }
    return false;
  }
  p.vu = true;
  if (!p.ready || !right(p.q, message.content, g.faute)) return false;
  // Tout est décidé avant la première attente : la première bonne réponse gagne, une seule fois.
  after(p, guild);
  const time = Math.max(0, (message.createdTimestamp || horloge.now()) - p.start);
  const bonus = word(g) && status(guild, message.member) ? g.bonus : 0, quick = g.vite && time < g.vite * 1000 ? 1 : 0;
  const total = value(g, p.q.level) + bonus + quick;
  const e = points.add(guild.id, uid, total, horloge.now(), { win: { time }, reset: g.remise });
  const lines = [
    `**Temps :** ${(time / 1000).toFixed(2).replace('.', ',')} s · **+${pts(total)}**${bonus + quick ? ` (+${bonus + quick} bonus)` : ''} · **Total : ${pts(e.t)}**`,
    bonus ? `**Bonus /${kit.clean(word(g), 30)} :** +${pts(bonus)}` : null,
    quick ? '**Bonus de rapidité :** +1 pt' : null,
    !bonus && word(g) && g.bonus && hasPresence(client) ? `-# ${text(guild, 'rumeurs')}` : null,
  ].filter(Boolean);
  await send(message.channel, kit.fiche({ title: `${text(guild, 'titreGagne')} <@${uid}>`, parts: [lines.join('\n')], foot: foot(guild) }))
    .catch(x => console.error('[games] victoire', x.message));
  await reward(guild, uid, e.t);
  return true;
}

// ---------- Les rôles de palier ----------
const giveable = role => Boolean(role && !role.managed && role.editable !== false);
// Les paliers atteints sont donnés ; après un retrait de points, ceux qui ne le sont plus partent.
async function reward(guild, uid, total, remove = false) {
  const tiers = points.get(guild.id).paliers;
  if (!tiers.length) return;
  const member = guild.members.cache.get(uid) || await guild.members.fetch(uid).catch(() => null);
  if (!member) return;
  for (const t of tiers) {
    const role = guild.roles.cache.get(t.role), has = member.roles.cache.has(t.role);
    if (!giveable(role)) continue;
    if (total >= t.pts && !has) await member.roles.add(role, 'Palier de points').catch(() => {});
    else if (remove && total < t.pts && has) await member.roles.remove(role, 'Palier de points').catch(() => {});
  }
}

// ---------- La semaine ----------
async function week(guild, now) {
  const g = reglages.get(guild.id);
  points.turn(guild.id, now, g.remise);
  const data = points.get(guild.id), a = data.annonce;
  if (!a) return;
  data.annonce = null; points.save();
  const first = a.podium[0][0], role = g.topRole && guild.roles.cache.get(g.topRole);
  if (giveable(role)) {
    const old = data.top && data.top !== first && await guild.members.fetch(data.top).catch(() => null);
    if (old) await old.roles.remove(role, 'Premier de la semaine').catch(() => {});
    const member = await guild.members.fetch(first).catch(() => null);
    if (member) await member.roles.add(role, 'Premier de la semaine').catch(() => {});
    data.top = first; points.save();
  }
  const channel = g.annonce && guild.channels.cache.get(g.salonAnnonce || g.salons[0]);
  if (!channel) return;
  const lines = a.podium.map(([id, n], k) => `**${k + 1}.** <@${id}> : ${pts(n)}`);
  await channel.send(kit.fiche({ title: 'Podium de la semaine', parts: [lines.join('\n')], foot: foot(guild) })).catch(e => console.error('[games] podium', e.message));
}

// ---------- L'horloge ----------
function silent(g, now) {
  const from = Number(g.silenceDe), to = Number(g.silenceA);
  if (g.silenceDe === 'non' || g.silenceA === 'non' || from === to) return false;
  const h = points.paris(now).hour;
  return from < to ? h >= from && h < to : h >= from || h < to;
}
// Personne n'a écrit pendant plusieurs parties de suite : le bot attend un message au lieu de jouer tout seul.
const endormi = (g, r) => Boolean(g.pause && r?.vides >= g.pause);
const alive = (g, r) => !g.messages || (r.msgs >= g.messages && r.gens.size >= Math.min(g.personnes, g.messages));
const NEED = [[P.ViewChannel, 'voir le salon'], [P.SendMessages, 'envoyer des messages'], [P.AttachFiles, 'joindre des fichiers']];
function missing(channel) {
  const me = channel.guild.members.me, perms = me && channel.permissionsFor?.(me);
  return perms ? NEED.filter(([bit]) => !perms.has(bit)).map(x => x[1]) : [];
}
async function progress(p, guild, now) {
  const channel = guild.channels.cache.get(p.cid);
  if (!channel) return after(p, guild);
  const g = reglages.get(guild.id), length = g.duree * 1000, elapsed = now - p.start;
  if (elapsed >= length) return end(p, channel, text(guild, 'titreFin'), 'Personne n’a trouvé la bonne réponse à temps.');
  const due = Math.min(2, Math.floor(elapsed / (length / 3)));
  if (p.hints >= due) return;
  const n = p.hints++, hint = p.q.indices[n];
  if (!hint) return;
  await send(channel, kit.fiche({ title: `${text(guild, 'titreIndice')} ${n + 1}/${p.q.indices.length}`, parts: [p.q.perso ? kit.clean(hint, 300) : hint] }), p.q.perso)
    .catch(e => console.error('[games] indice', e.message));
}
async function tick(client) {
  const now = horloge.now(), jobs = [];
  for (const p of parties.values()) {
    const guild = client.guilds.cache.get(p.gid);
    if (!guild) parties.delete(p.cid); else if (p.ready) jobs.push(progress(p, guild, now));
  }
  for (const guild of client.guilds.cache.values()) {
    const g = reglages.get(guild.id);
    jobs.push(week(guild, now));
    if (!g.on) continue;
    for (const cid of g.salons) {
      const channel = guild.channels.cache.get(cid);
      if (!channel || parties.has(cid)) continue;
      const r = pace(cid);
      if (!r.next) r.next = suivante(g, cid, now);
      if (now < r.next || silent(g, now) || !alive(g, r) || endormi(g, r)) continue;
      if (missing(channel).length) { r.next = now + wait(g); continue; }
      jobs.push(start(channel));
    }
  }
  await Promise.all(jobs.map(j => j.catch(e => console.error('[games]', e.message))));
}
// L'heure de la prochaine partie, calculée tout de suite (pour la montrer après un réglage).
function prevoir(guild) {
  const g = reglages.get(guild.id), now = horloge.now();
  if (g.on) for (const cid of g.salons) { const r = pace(cid); if (!r.next) r.next = suivante(g, cid, now); }
}
// Après un redémarrage : les parties coupées sont annulées proprement, puis le rythme reprend.
async function resume(client) {
  for (const [cid, gid] of Object.entries(store.all())) {
    if (parties.has(cid)) continue;
    delete store.all()[cid]; store.save();
    const channel = client.guilds.cache.get(gid)?.channels.cache.get(cid);
    await channel?.send(kit.note('**Partie annulée.** Le bot a redémarré, une autre arrivera bientôt.')).catch(() => {});
  }
}
let timer = null;
async function boot(client) {
  await resume(client);
  if (timer) clearInterval(timer);
  timer = setInterval(() => tick(client).catch(e => console.error('[games]', e.message)), 1000);
  timer.unref?.();
}
// Le salon ne joue plus : son compte repart de zéro au prochain réglage.
reglages.changed((guild, key) => {
  if (['on', 'salons', 'min', 'max'].includes(key)) for (const cid of reglages.get(guild.id).salons) { const r = rythme.get(cid); if (r) r.next = 0; }
  if (key === 'image') return image.keep(guild.id, reglages.get(guild.id).image).then(error => (error ? soucis.set(`image ${guild.id}`, error) : soucis.delete(`image ${guild.id}`)));
});

module.exports = { horloge, parties, rythme, soucis, start, stop, answer: answerFrom, tick, resume, boot, status, hasPresence, reward, giveable, missing, silent, endormi, prevoir, word, text };
