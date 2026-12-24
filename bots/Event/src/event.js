const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, ActionRowBuilder,
  ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags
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
// Durees de la roue (meme chance pour chacune).
const PRIZES = ['1h', '1j', '2j', '3j', '4j', '5j'];
const HOUR = 3600 * 1000;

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
const isOwner = (userId, sub) => userId === sub?.ownerId || fromRoot('config').ownerIds.includes(userId);
// La roue ne donne des bots que si ce bot Event appartient a un owner du manager.
const canGrant = sub => fromRoot('config').ownerIds.includes(sub?.ownerId);

function dropView(dropId, winnerId) {
  const button = new ButtonBuilder().setCustomId(`ev_claim:${dropId}`)
    .setLabel(winnerId ? 'Déjà récupéré' : 'Récupérer')
    .setStyle(winnerId ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setDisabled(!!winnerId)
    .setEmoji(winnerId ? EMO.pris : EMO.recup);
  return box([
    `## ${EMO.point} Point à récupérer`,
    winnerId ? `<@${winnerId}> a remporté le point.` : 'Le premier qui clique gagne **1 point**.',
    `-# ${COST} points = 1 tour de roue`
  ], button);
}

function wheelView() {
  const S = fromRoot('utils/shop');
  const bots = S.products().filter(p => p !== 'Event').slice(0, 25);
  const menu = new StringSelectMenuBuilder().setCustomId('ev_wheel')
    .setPlaceholder('Faire tourner la roue : choisis ton bot')
    .addOptions(bots.map(p => ({ label: p, value: p, emoji: EMO.bot })));
  return box([
    `## ${EMO.roue} La roue`,
    `Un tour coûte **${COST} points**.`,
    `Choisis ton bot, la roue tire sa durée : ${PRIZES.join(', ')}.`
  ], menu);
}

async function sendDrop(client, guildId) {
  const g = guild(guildId);
  const channel = await client.channels.fetch(g.channelId);
  const id = Date.now().toString(36);
  await channel.send(dropView(id));
  g.dropId = id;
  save();
}

async function tick(client) {
  for (const [id, g] of Object.entries(state.guilds)) {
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
  const total = (g.points[i.user.id] || 0) + 1;
  g.points[i.user.id] = total;
  save();
  await i.update(dropView(dropId, i.user.id));
  await i.followUp(secret([`## ${EMO.succes} Point gagné`, `Tu as **${total} point(s)**.`]));
}

async function spin(i, sub) {
  await i.update(wheelView()); // remet le menu a zero
  const answer = lines => i.followUp(secret(lines));
  if (!canGrant(sub)) return answer([`## ${EMO.erreur} Roue désactivée`, 'Ce bot doit appartenir à un owner du manager.']);
  const S = fromRoot('utils/shop');
  const G = fromRoot('utils/gifts');
  const product = i.values[0];
  if (product === 'Event' || !S.products().includes(product)) return answer([`## ${EMO.erreur} Indisponible`, 'Ce bot n’est plus proposé.']);
  const g = guild(i.guildId);
  const points = g.points[i.user.id] || 0;
  if (points < COST) return answer([`## ${EMO.erreur} Pas assez de points`, `Tu as **${points}/${COST}** points.`]);
  g.points[i.user.id] = points - COST;
  save();
  const prize = PRIZES[Math.floor(Math.random() * PRIZES.length)];
  let won;
  try {
    won = G.grantBot(i.user.id, product, G.parseDuration(prize), 'roue');
  } catch (e) {
    g.points[i.user.id] += COST;
    save();
    throw e;
  }
  const lines = [
    `## ${EMO.gain} La roue a tourné`,
    `Tu gagnes **${product}** pendant **${prize}** (n°${won.id}).`,
    `Expire <t:${Math.floor(won.expiresAt / 1000)}:R>.`,
    'Sur le bot manager, fais `/changetoken` pour le démarrer, puis `/mybots` pour le gérer.'
  ];
  await i.user.send(box(lines)).catch(() => {});
  await answer(lines);
}

module.exports = { EMO, box, secret, guild, save, isOwner, dropView, wheelView, sendDrop, tick, claim, spin, COST, HOUR };
