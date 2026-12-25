// Petits jeux dans un salon : pendu (tout le salon joue), morpion et puissance 4 (contre un membre).
// Tout en containers. Une partie s'arrête seule après 10 minutes sans coup.
const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags, AttachmentBuilder } = require('discord.js');
const { card, td, sep, V2, ContainerBuilder } = require('./ui');

const IDLE = 10 * 60_000;
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
function view(color, parts) {
  return { components: [card(color, parts)], flags: V2, allowedMentions: { parse: [] } };
}
const secret = t => ({ components: [new ContainerBuilder().setAccentColor(0x6b7280).addTextDisplayComponents(td(t))], flags: V2 | MessageFlags.Ephemeral });
async function post(i, payload) {
  if (i.viaPrefix) return i.reply(payload);
  const r = await i.reply({ ...payload, withResponse: true });
  return r?.resource?.message || i.fetchReply();
}
const nameOf = u => (u?.globalName || u?.username || 'quelqu’un').replace(/[*_~`|]/g, '');

// ------------------------------------------------------------------ pendu
const WORDS = ('discord serveur bouteille chocolat montagne papillon ordinateur guitare dragon fromage pyramide tornade vampire baleine ' +
  'parapluie champignon astronaute horloge citrouille trampoline kangourou bibliotheque cactus girafe moustache volcan pirate ' +
  'licorne saucisson aquarium boussole crocodile escargot fantome hamster igloo jongleur marmotte ninja pingouin robot sorciere ' +
  'telescope tortue vacances yaourt zebre camion biscuit cerise dinosaure etoile flamant galaxie hibou') .split(/\s+/).filter(Boolean);
const STEPS = ['```\n  +---+\n      |\n      |\n      |\n     ===```', '```\n  +---+\n  O   |\n      |\n      |\n     ===```', '```\n  +---+\n  O   |\n  |   |\n      |\n     ===```',
  '```\n  +---+\n  O   |\n /|   |\n      |\n     ===```', '```\n  +---+\n  O   |\n /|\\  |\n      |\n     ===```', '```\n  +---+\n  O   |\n /|\\  |\n /    |\n     ===```', '```\n  +---+\n  O   |\n /|\\  |\n / \\  |\n     ===```'];

async function pendu(i) {
  const word = WORDS[crypto.randomInt(0, WORDS.length)];
  const found = new Set(), wrong = new Set();
  const shown = () => [...word].map(c => (found.has(c) ? c.toUpperCase() : '\\_')).join(' ');
  const won = () => [...word].every(c => found.has(c));
  const menus = () => ['abcdefghijklm', 'nopqrstuvwxyz'].map((set, k) => row(new StringSelectMenuBuilder().setCustomId(`pd_${k}`).setPlaceholder(k ? 'Lettres N à Z' : 'Lettres A à M')
    .addOptions([...set].filter(c => !found.has(c) && !wrong.has(c)).map(c => ({ label: c.toUpperCase(), value: c }))).setDisabled(![...set].some(c => !found.has(c) && !wrong.has(c)))));
  const draw = async (end) => {
    const v = screen(end);
    if (!game.image) return v;
    return { ...v, files: [new AttachmentBuilder(await game.image(g), { name: 'plateau.png' })], attachments: [] };
  };
  const screen = (end) => view(end === 'win' ? 0x2fa36b : end === 'lose' ? 0xd94a4a : 0x8b7cff, [
    `## Pendu\n${end ? '' : 'Tout le salon peut jouer : choisis une lettre.'}`, '-', STEPS[wrong.size], `# ${shown()}`,
    wrong.size ? `-# Lettres fausses : ${[...wrong].join(' ').toUpperCase()} (${wrong.size}/6)` : '-# Aucune erreur pour l’instant.',
    end === 'win' ? `Gagné ! Le mot était **${word.toUpperCase()}**.` : end === 'lose' ? `Perdu… Le mot était **${word.toUpperCase()}**.` : null,
    ...(end ? [] : menus())]);
  const msg = await post(i, screen());
  const col = msg.createMessageComponentCollector({ idle: IDLE });
  col.on('collect', async x => {
    const c = x.values?.[0];
    if (!c || found.has(c) || wrong.has(c)) return x.deferUpdate().catch(() => {});
    (word.includes(c) ? found : wrong).add(c);
    const end = won() ? 'win' : wrong.size >= 6 ? 'lose' : null;
    await x.update(screen(end)).catch(() => {});
    if (end) col.stop('end');
  });
  col.on('end', (_, why) => { if (why !== 'end') msg.edit(view(0x6b7280, ['## Pendu', `Partie abandonnée. Le mot était **${word.toUpperCase()}**.`])).catch(() => {}); });
}

// ------------------------------------------------------------------ duels (morpion, puissance 4)
async function duel(i, game) {
  const p1 = i.user, p2 = i.options.getUser('adversaire');
  if (!p2 || p2.bot || p2.id === p1.id) return i.reply(secret('Choisis un autre membre comme adversaire (pas toi ni un bot).'));
  const g = game.make();
  let turn = 0; const P = [p1, p2];
  const screen = (end) => view(end ? (end === 'nul' ? 0x6b7280 : 0x2fa36b) : 0x8b7cff, [
    `## ${game.title}\n${nameOf(p1)} ${game.marks[0]}  contre  ${game.marks[1]} ${nameOf(p2)}`, '-',
    ...game.render(g, end),
    end === 'nul' ? 'Match nul !' : end ? `**${nameOf(P[end - 1])}** gagne !` : `C’est à **${nameOf(P[turn])}** ${game.marks[turn]} de jouer.`,
    ...game.rows(g, Boolean(end))]);
  const msg = await post(i, { ...(await draw()), allowedMentions: { users: [p2.id] } });
  const col = msg.createMessageComponentCollector({ idle: IDLE });
  col.on('collect', async x => {
    if (![p1.id, p2.id].includes(x.user.id)) return x.reply(secret('Cette partie ne te concerne pas.')).catch(() => {});
    if (x.user.id !== P[turn].id) return x.reply(secret('Ce n’est pas ton tour.')).catch(() => {});
    if (!game.play(g, x.customId, turn + 1)) return x.reply(secret('Case impossible.')).catch(() => {});
    const w = game.winner(g);
    turn = 1 - turn;
    await x.update(await draw(w)).catch(() => {});
    if (w) col.stop('end');
  });
  col.on('end', (_, why) => { if (why !== 'end') msg.edit({ ...view(0x6b7280, [`## ${game.title}`, 'Partie abandonnée : plus personne ne jouait.']), attachments: [] }).catch(() => {}); });
}

const LINES3 = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const MORPION = {
  title: 'Morpion', marks: ['(X)', '(O)'],
  make: () => Array(9).fill(0),
  play: (b, id, p) => { const k = Number(id.slice(3)); if (!(k >= 0 && k < 9) || b[k]) return false; b[k] = p; return true; },
  winner: b => { for (const [a, c, d] of LINES3) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a]; return b.every(Boolean) ? 'nul' : 0; },
  render: () => [],
  rows: (b, done) => [0, 1, 2].map(r => row(...[0, 1, 2].map(c => { const k = r * 3 + c; return btn(`mp_${k}`, b[k] === 1 ? 'X' : b[k] === 2 ? 'O' : '·', b[k] === 1 ? ButtonStyle.Danger : b[k] === 2 ? ButtonStyle.Primary : ButtonStyle.Secondary, done || Boolean(b[k])); }))),
};

const W = 7, H = 6;
const P4 = {
  title: 'Puissance 4', marks: ['(rouge)', '(jaune)'],
  make: () => Array.from({ length: H }, () => Array(W).fill(0)),
  play: (b, id, p) => { const c = Number(id.slice(3)); if (!(c >= 0 && c < W)) return false; for (let r = H - 1; r >= 0; r--) if (!b[r][c]) { b[r][c] = p; return true; } return false; },
  winner: b => {
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const v = b[r][c]; if (!v) continue;
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        let k = 1; while (k < 4 && b[r + dr * k]?.[c + dc * k] === v) k++;
        if (k === 4) return v;
      }
    }
    return b[0].every(Boolean) ? 'nul' : 0;
  },
  render: () => [{ gallery: 'attachment://plateau.png' }],
  image: async b => {
    const P = require('pureimage'), { PassThrough } = require('stream');
    const S = 70, img = P.make(W * S + 20, H * S + 20), c = img.getContext('2d');
    c.fillStyle = '#2b2d31'; c.fillRect(0, 0, W * S + 20, H * S + 20);
    c.fillStyle = '#3b5bdb'; c.fillRect(6, 6, W * S + 8, H * S + 8);
    for (let r = 0; r < H; r++) for (let k = 0; k < W; k++) {
      c.fillStyle = b[r][k] === 1 ? '#ED4245' : b[r][k] === 2 ? '#FEE75C' : '#1e1f22';
      c.beginPath(); c.arc(10 + k * S + S / 2, 10 + r * S + S / 2, S * 0.38, 0, Math.PI * 2); c.fill();
    }
    const out = new PassThrough(), parts = []; out.on('data', d => parts.push(d));
    await P.encodePNGToStream(img, out);
    return Buffer.concat(parts);
  },
  rows: (b, done) => [row(...[0, 1, 2, 3].map(c => btn(`p4_${c}`, String(c + 1), ButtonStyle.Secondary, done || Boolean(b[0][c])))), row(...[4, 5, 6].map(c => btn(`p4_${c}`, String(c + 1), ButtonStyle.Secondary, done || Boolean(b[0][c]))))],
};

module.exports = { pendu, morpion: i => duel(i, MORPION), puissance4: i => duel(i, P4), _test: { MORPION, P4, WORDS } };
