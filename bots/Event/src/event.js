const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, MediaGalleryBuilder, MessageFlags
} = require('discord.js');

// Modules du manager racine (le bot Event tourne dans le meme processus).
const ROOT = path.join(__dirname, '..', '..', '..');
const fromRoot = p => require(path.join(ROOT, p));

const COST = 6;
// Emojis du Developer Portal de l'application du bot Event.
const EMO = {
  point: '<:30335coinsbrawlstars:1585631953137311836>',
  recup: '<a:3445giftanimation:1585631270291902545>',
  pris: '<:357469silverpadlockicon:1585631283667800084>',
  roue: '<:214865ferriswheel:1585631276675768390>',
  bot: '<:276022clydebot:1585631279116845196>',
  gain: '<:332798purealabastertrophy:1585631273626370138>',
  succes: '<:644302whiteverifiedbadgeicon:1585631271936204920>',
  erreur: '<a:7047refused:1585632660083052826>'
};
// Role ping a chaque envoi de points.
const PING_ROLE = '1585594464737431575';
// Durees et bots de la roue (tirage au hasard, meme chance pour chacun).
const PRIZES = ['1j', '2j', '3j', '4j', '5j'];
const EXCLUDED = new Set(['Event', 'Manager', 'Musique', 'Musique V2', 'Raid', 'Boost', 'Coin']);
const IMAGE = path.join(__dirname, '..', 'assets', 'roue.jpg');
const wheelBots = () => fromRoot('utils/shop').products().filter(p => !EXCLUDED.has(p));
const pick = list => list[Math.floor(Math.random() * list.length)];
const HOUR = 3600 * 1000;
const QUIZ_HOURS = 1;
const QUIZ = require('../assets/quiz.json').questions;
const shuffle = list => {
  const a = [...list];
  for (let n = a.length - 1; n > 0; n--) {
    const k = Math.floor(Math.random() * (n + 1));
    [a[n], a[k]] = [a[k], a[n]];
  }
  return a;
};

const FILE = path.join(__dirname, '..', 'data', 'state.json');
let state = { guilds: {} };
try {
  state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(state));
  fs.renameSync(`${FILE}.tmp`, FILE);
}
const guild = id => (state.guilds[id] ??= { points: {} });
// Réglages du serveur (site), avec les valeurs d'origine par défaut.
const conf = id => ({ cost: COST, dropMin: 1, dropMax: 2, quizHours: QUIZ_HOURS, quizPoints: 1, pingRole: PING_ROLE, prizes: PRIZES, bots: [], ...(guild(id).conf || {}) });
const plural = n => `**${n} point${n > 1 ? 's' : ''}**`;
// Bots que la roue de ce serveur peut donner (aucun choix = tous).
function botsFor(guildId) {
  const chosen = conf(guildId).bots;
  const list = wheelBots();
  const kept = list.filter(p => chosen.includes(p));
  return kept.length ? kept : list;
}

const text = c => new TextDisplayBuilder().setContent(c);
function box(lines, component) {
  const c = new ContainerBuilder().addTextDisplayComponents(text(lines[0]))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(lines.slice(1).join('\n')));
  if (component) c.addActionRowComponents(new ActionRowBuilder().addComponents(component));
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}
const secret = lines => {
  const p = box(lines);
  p.flags |= MessageFlags.Ephemeral;
  return p;
};

// Reserve au proprietaire du bot et aux owners du manager : sinon n'importe qui
// pourrait inviter le bot sur son serveur et se fabriquer des bots gratuits.
// Les owners ajoutés avec /owner add (data/owners.json) comptent aussi.
const extraOwners = () => { try { const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'owners.json'), 'utf8')); return (Array.isArray(r) ? r : r.owners || []).map(String); } catch { return []; } };
const isOwner = (userId, sub) => userId === sub?.ownerId || fromRoot('config').ownerIds.includes(userId) || extraOwners().includes(String(userId));
// La roue ne donne des bots que si ce bot Event appartient a un owner du manager.
const canGrant = sub => fromRoot('config').ownerIds.includes(sub?.ownerId);

function dropView(guildId, dropId, amount, winnerId) {
  const { cost, pingRole, dropTitle, dropText } = conf(guildId);
  const button = new ButtonBuilder().setCustomId(`ev_claim:${dropId}`)
    .setLabel(winnerId ? 'Déjà récupéré' : 'Récupérer')
    .setStyle(winnerId ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setDisabled(!!winnerId)
    .setEmoji(winnerId ? EMO.pris : EMO.recup);
  const pts = `**${amount} point${amount > 1 ? 's' : ''}**`;
  const view = box([
    `## ${EMO.point} ${dropTitle || 'Points à récupérer'}`,
    ...(pingRole ? [`<@&${pingRole}>`] : []),
    winnerId ? `<@${winnerId}> a remporté ${pts}.` : `${dropText ? `${dropText}\n` : ''}Le premier qui clique gagne ${pts}.`,
    `-# ${cost} points = 1 tour de roue pour gagner un bot`
  ], button);
  view.allowedMentions = { roles: pingRole ? [pingRole] : [] };
  return view;
}

function wheelView(guildId) {
  const { cost, prizes } = conf(guildId);
  const c = new ContainerBuilder()
    .addTextDisplayComponents(text(`## ${EMO.roue} La roue`))
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems({ media: { url: 'attachment://roue.jpg' } }))
    .addTextDisplayComponents(text(`Un tour coûte **${cost} points**.\nBot et durée (${prizes.join(', ')}) tirés au hasard : ${botsFor(guildId).join(', ')}.`))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ev_spin').setLabel('Lancer la roue')
        .setStyle(ButtonStyle.Primary).setEmoji(EMO.roue)));
  return { components: [c], files: [{ attachment: IMAGE, name: 'roue.jpg' }], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

async function sendDrop(client, guildId) {
  const g = guild(guildId);
  const channel = await client.channels.fetch(g.channelId);
  const id = Date.now().toString(36);
  const { dropMin, dropMax } = conf(guildId);
  const amount = dropMin + Math.floor(Math.random() * (Math.max(dropMin, dropMax) - dropMin + 1));
  await channel.send(dropView(guildId, id, amount));
  g.dropId = id;
  g.amount = amount;
  save();
}

// Question du bot, ou question du serveur écrite sur le site (gardée avec le quiz en cours).
const questionOf = current => current.custom || QUIZ[current.index];

function quizView(guildId, current, winnerId) {
  const { quizPoints, pingRole } = conf(guildId);
  const q = questionOf(current);
  const buttons = current.options.map((option, n) => new ButtonBuilder()
    .setCustomId(`ev_quiz:${current.id}:${n}`)
    .setLabel(option)
    .setStyle(winnerId && option === q.correct_answer ? ButtonStyle.Success : ButtonStyle.Secondary)
    .setDisabled(!!winnerId));
  const lines = winnerId
    ? [`<@${winnerId}> a trouvé et gagne ${plural(quizPoints)}.`, `**Réponse :** ${q.correct_answer}`, ...(q.explanation ? [q.explanation] : [])]
    : [`Le premier qui trouve la réponse gagne ${plural(quizPoints)}.`, '-# Un seul essai par personne.'];
  const c = new ContainerBuilder()
    .addTextDisplayComponents(text(`## ${EMO.point} Quiz${pingRole ? `\n<@&${pingRole}>` : ''}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(`**${q.question}**\n${lines.join('\n')}`));
  // Un bouton par ligne : les réponses longues restent lisibles sur mobile.
  for (const b of buttons) c.addActionRowComponents(new ActionRowBuilder().addComponents(b));
  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { roles: pingRole ? [pingRole] : [] } };
}

async function sendQuiz(client, guildId) {
  const quiz = guild(guildId).quiz;
  const channel = await client.channels.fetch(quiz.channelId);
  // Toutes les questions passent une fois avant qu'une ne revienne.
  const own = conf(guildId).questions || [];
  if (own.length && (conf(guildId).onlyOwn || Math.random() < 0.5)) {
    const n = (quiz.ownNext || 0) % own.length;
    const x = own[n];
    const custom = { question: x.question, options: [x.good, x.bad1, x.bad2, x.bad3].filter(Boolean), correct_answer: x.good, explanation: x.explain || '' };
    const current = { id: Date.now().toString(36), custom, options: shuffle(custom.options), tried: [] };
    const previous = quiz.current;
    quiz.current = current;
    try { await channel.send(quizView(guildId, current)); } catch (e) { quiz.current = previous; throw e; }
    quiz.ownNext = n + 1;
    return save();
  }
  let queue = (quiz.queue || []).filter(n => n < QUIZ.length);
  if (!queue.length) queue = shuffle(QUIZ.map((_, n) => n));
  const [index, ...rest] = queue;
  const current = { id: Date.now().toString(36), index, options: shuffle(QUIZ[index].options), tried: [] };
  const previous = quiz.current;
  quiz.current = current;
  try {
    await channel.send(quizView(guildId, current));
  } catch (e) {
    quiz.current = previous;
    throw e;
  }
  quiz.queue = rest;
  save();
}

async function answerQuiz(i) {
  const quiz = guild(i.guildId).quiz;
  const [, quizId, choice] = i.customId.split(':');
  const current = quiz?.current;
  // Verification et attribution sans await : un seul gagnant possible.
  if (current?.id !== quizId) return i.reply(secret([`## ${EMO.erreur} Trop tard`, 'Cette question est terminée.']));
  if (current.tried.includes(i.user.id)) return i.reply(secret([`## ${EMO.erreur} Déjà répondu`, 'Tu n’as qu’un essai par question.']));
  current.tried.push(i.user.id);
  if (current.options[choice] !== questionOf(current).correct_answer) {
    save();
    return i.reply(secret([`## ${EMO.erreur} Mauvaise réponse`, 'Retente ta chance à la prochaine question.']));
  }
  quiz.current = null;
  const g = guild(i.guildId);
  const total = (g.points[i.user.id] || 0) + conf(i.guildId).quizPoints;
  g.points[i.user.id] = total;
  save();
  await i.update(quizView(i.guildId, current, i.user.id));
  await i.followUp(secret([`## ${EMO.succes} Bonne réponse`, `Tu as **${total} point(s)**.`]));
}

function topView(guildId) {
  const best = Object.entries(guild(guildId).points)
    .filter(([, points]) => points > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);
  const medals = ['🥇', '🥈', '🥉'];
  const lines = best.map(([userId, points], n) => `${medals[n] || `**${n + 1}.**`} <@${userId}> : **${points}** point${points > 1 ? 's' : ''}`);
  return box([
    `## ${EMO.gain} Top 10`,
    ...(lines.length ? lines : ['Aucun point pour le moment.']),
    `-# Mis à jour <t:${Math.floor(Date.now() / 1000)}:R>`
  ]);
}

async function updateTop(client, guildId) {
  const g = guild(guildId);
  const top = g.top;
  try {
    const channel = await client.channels.fetch(top.channelId);
    await channel.messages.edit(top.messageId, topView(guildId)).catch(async e => {
      // Discord limite les modifications d'un message de plus d'une heure : on le remplace par un nouveau.
      if (e.code !== 30046) throw e;
      const old = top.messageId;
      top.messageId = (await channel.send(topView(guildId))).id;
      save();
      await channel.messages.delete(old).catch(() => {});
    });
  } catch (e) {
    // Message ou salon supprime : on arrete de le mettre a jour.
    if (e.code !== 10008 && e.code !== 10003) throw e;
    if (g.top === top) delete g.top;
    save();
  }
}

async function tick(client) {
  for (const [id, g] of Object.entries(state.guilds)) {
    if (g.top && Date.now() >= g.top.nextAt && client.guilds.cache.has(id)) {
      // Un peu moins de 60 s : le minuteur passe toutes les 30 s.
      g.top.nextAt = Date.now() + 55000;
      await updateTop(client, id).catch(e => console.error('[event] top', e.message));
    }
    const quiz = g.quiz;
    if (quiz?.enabled && Date.now() >= quiz.nextAt && client.guilds.cache.has(id)) {
      quiz.nextAt = Date.now() + conf(id).quizHours * HOUR;
      save();
      await sendQuiz(client, id).catch(e => console.error('[event] quiz', e.message));
    }
    if (!g.channelId || !g.hours || Date.now() < g.nextAt || !client.guilds.cache.has(id)) continue;
    g.nextAt = Date.now() + g.hours * HOUR;
    save();
    await sendDrop(client, id).catch(e => console.error('[event] envoi', e.message));
  }
}

async function claim(i) {
  const g = guild(i.guildId);
  const dropId = i.customId.split(':')[1];
  // Verification et attribution sans await : un seul gagnant possible.
  if (g.dropId !== dropId) return i.reply(secret([`## ${EMO.erreur} Trop tard`, 'Ce point n’est plus disponible.']));
  g.dropId = null;
  const amount = g.amount || 1;
  const total = (g.points[i.user.id] || 0) + amount;
  g.points[i.user.id] = total;
  save();
  await i.update(dropView(i.guildId, dropId, amount, i.user.id));
  await i.followUp(secret([`## ${EMO.succes} Points gagnés`, `Tu as **${total} point(s)**.`]));
}

async function spin(i, sub) {
  const answer = lines => i.reply(secret(lines));
  if (!canGrant(sub)) return answer([`## ${EMO.erreur} Roue désactivée`, 'Ce bot doit appartenir à un owner du manager.']);
  const G = fromRoot('utils/gifts');
  const { cost, prizes } = conf(i.guildId);
  const bots = botsFor(i.guildId);
  if (!bots.length) return answer([`## ${EMO.erreur} Indisponible`, 'Aucun bot à gagner pour le moment.']);
  const g = guild(i.guildId);
  const points = g.points[i.user.id] || 0;
  if (points < cost) return answer([`## ${EMO.erreur} Pas assez de points`, `Tu as **${points}/${cost}** points.`]);
  g.points[i.user.id] = points - cost;
  save();
  const product = pick(bots);
  const prize = pick(prizes);
  let won;
  let extended = false;
  try {
    const { data, save: saveManager } = fromRoot('utils/db');
    const dur = G.parseDuration(prize);
    // Bot du meme type deja actif : on ajoute le temps gagne (celui qui expire en premier).
    won = data.subs
      .filter(x => x.ownerId === i.user.id && x.product === product && !x.expired && !x.disabled && !x.suspended && x.expiresAt > Date.now())
      .sort((a, b) => a.expiresAt - b.expiresAt)[0];
    if (won) {
      extended = true;
      won.expiresAt += dur.ms;
      won.reminded3 = won.expiresAt - Date.now() <= 7 * 24 * HOUR;
      won.reminded1 = won.expiresAt - Date.now() <= 24 * HOUR;
      saveManager();
    } else {
      won = G.grantBot(i.user.id, product, dur, 'roue');
    }
  } catch (e) {
    g.points[i.user.id] += cost;
    save();
    throw e;
  }
  if (extended) {
    try { fromRoot('utils/runner').writeConfig(won); } catch (e) { console.error('[event] config', e.message); }
  }
  const lines = [
    `## ${EMO.gain} La roue a tourné`,
    `${EMO.bot} Tu gagnes **${product}** pendant **${prize}**.`,
    extended ? `Le temps est ajouté à ton bot n°${won.id}.` : `Nouveau bot n°${won.id}.`,
    `Expire <t:${Math.floor(won.expiresAt / 1000)}:R>.`,
    extended
      ? 'Retrouve-le dans `/mybots` sur le bot manager.'
      : 'Sur le bot manager, fais `/changetoken` pour le démarrer, puis `/mybots` pour le gérer.'
  ];
  // Ensemble : attendre le message privé avant de répondre pouvait dépasser les 3 secondes de Discord.
  await Promise.all([answer(lines), i.user.send(box(lines)).catch(() => {})]);
}

module.exports = { PRIZES, conf, wheelBots, PING_ROLE, EMO, box, secret, guild, save, isOwner, dropView, wheelView, sendDrop, tick, claim, spin, sendQuiz, answerQuiz, topView, COST, HOUR, QUIZ_HOURS };
