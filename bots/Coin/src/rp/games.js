const { view, send, whisper, button, row, rand, amountOf, listen, ButtonStyle, nf } = require('./ui');
const { account, lock } = require('./store');

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Lit la mise, la bloque, ou répond avec l'erreur
function solo(ctx, raw, usage) {
  const { message, client, gid, me, p } = ctx;
  const bet = amountOf(raw, account(client, gid, me).wallet);
  if (!Number.isSafeInteger(bet) || bet <= 0) { send(message, 'Erreur', `\`${p}${usage}\``); return null; }
  const l = lock(client, gid, [me], bet);
  if (l.error) { send(message, 'Erreur', l.error); return null; }
  return { bet, settle: l.settle };
}

async function slots(ctx) {
  const game = solo(ctx, ctx.args[0], 'slots montant|all');
  if (!game) return;
  const { bet, settle } = game;
  const symbols = ['7', 'BAR', 'A', 'K', 'Q'];
  const roll = () => [0, 1, 2].map(() => symbols[rand(0, 4)]);
  const r = roll();
  const same = new Set(r).size;
  const gain = same === 1 ? bet * 5 : same === 2 ? Math.floor(bet * 1.5) : 0;
  settle({ [ctx.me]: gain });
  const frame = (reels, body) => view('Slots', `# ${reels.join(' | ')}\n${body}`);
  const msg = await ctx.message.reply(frame(roll(), `Mise : **${nf(bet)}** coins`));
  for (let i = 0; i < 3; i++) { await sleep(1200); await msg.edit(frame(roll(), `Mise : **${nf(bet)}** coins`)); }
  await sleep(1200);
  await msg.edit(frame(r, gain ? `Tu récupères **${nf(gain)}** coins.` : `Tu perds **${nf(bet)}** coins.`));
}

async function roulette(ctx) {
  const choice = ctx.args[1]?.toLowerCase();
  const number = /^\d+$/.test(choice ?? '') ? Number(choice) : null;
  if (!['rouge', 'noir', 'vert'].includes(choice) && (number === null || number > 36)) {
    return send(ctx.message, 'Erreur', `\`${ctx.p}roulette montant rouge|noir|vert|0-36\``);
  }
  const game = solo(ctx, ctx.args[0], 'roulette montant rouge|noir|vert|0-36');
  if (!game) return;
  const { bet, settle } = game;
  const reds = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
  const x = rand(0, 36);
  const color = x === 0 ? 'vert' : reds.includes(x) ? 'rouge' : 'noir';
  const factor = number !== null ? (number === x ? 36 : 0) : choice === color ? (color === 'vert' ? 36 : 2) : 0;
  settle({ [ctx.me]: bet * factor });
  const msg = await send(ctx.message, 'Roulette', `La bille tourne...\nMise : **${nf(bet)}** coins sur **${choice}**`);
  await sleep(5000);
  await msg.edit(view('Roulette', `La bille tombe sur **${x} ${color}**\n${factor ? `Tu récupères **${nf(bet * factor)}** coins (x${factor}).` : `Tu perds **${nf(bet)}** coins.`}`));
}

async function blackjack(ctx) {
  const game = solo(ctx, ctx.args[0], 'blackjack montant|all');
  if (!game) return;
  let { bet } = game;
  const { settle } = game;
  const deck = [];
  for (let s = 0; s < 4; s++) for (const v of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'V', 'D', 'R']) deck.push({ v });
  for (let i = deck.length - 1; i > 0; i--) { const j = rand(0, i); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const total = hand => {
    let t = 0, aces = 0;
    for (const c of hand) { if (c.v === 'A') { aces++; t += 11; } else t += Number(c.v) || 10; }
    while (t > 21 && aces--) t -= 10;
    return t;
  };
  const show = h => h.map(c => `\`${c.v}\``).join(' ');
  const you = [deck.pop(), deck.pop()], bot = [deck.pop(), deck.pop()];
  const table = hidden => `**Ta main** (${total(you)}) : ${show(you)}\n**Croupier** (${hidden ? '?' : total(bot)}) : ${hidden ? `${show([bot[0]])} \`??\`` : show(bot)}\nMise : **${nf(bet)}** coins`;
  const buttons = () => [row(button('hit', 'Tirer', ButtonStyle.Primary), button('stand', 'Rester'), button('quit', 'Abandonner', ButtonStyle.Danger))];
  const finish = () => {
    while (total(you) <= 21 && total(bot) < 17) bot.push(deck.pop());
    const a = total(you), b = total(bot);
    const natural = a === 21 && you.length === 2;
    let pay = 0, result = `Perdu, **${nf(bet)}** coins.`;
    if (a <= 21 && (b > 21 || a > b)) { pay = natural ? Math.floor(bet * 2.5) : bet * 2; result = `Gagné, tu récupères **${nf(pay)}** coins.`; }
    else if (a === b && a <= 21) { pay = bet; result = 'Égalité, mise rendue.'; }
    settle({ [ctx.me]: pay });
    return `${table(false)}\n\n${result}`;
  };
  if (total(you) === 21) return send(ctx.message, 'Blackjack', finish());
  // Message refusé par Discord : la mise est rendue, sinon le joueur reste bloqué « en partie ».
  const msg = await send(ctx.message, 'Blackjack', table(true), buttons()).catch(e => { settle({ [ctx.me]: bet }); throw e; });
  listen(msg, 60000, async (i, collector) => {
    if (i.user.id !== ctx.me) return whisper(i, 'Refusé', "Ce n'est pas ta partie.");
    if (collector.ended) return;
    let body = null;
    if (i.customId === 'hit') { you.push(deck.pop()); if (total(you) >= 21) body = finish(); }
    else if (i.customId === 'stand') body = finish();
    else {
      settle({ [ctx.me]: Math.floor(bet / 2) });
      body = `${table(false)}\n\nAbandon : la moitié de la mise est rendue.`;
    }
    if (body) collector.stop('done');
    await i.update(view('Blackjack', body ?? table(true), body ? [] : buttons()));
  }, async reason => {
    if (reason === 'done') return;
    settle({ [ctx.me]: Math.floor(bet / 2) });
    await msg.edit(view('Blackjack', `${table(false)}\n\nTemps écoulé : la moitié de la mise est rendue.`));
  });
}

// Demande de duel commune à gunfight, pfc et puissance4
async function duel(ctx, title, start) {
  const { message, client, gid, me, p, args, target } = ctx;
  const usage = () => send(message, 'Erreur', `\`${p}${ctx.command} @membre montant\``);
  if (!target || target.id === me) return usage();
  const bet = amountOf(args[1], account(client, gid, me).wallet);
  if (!Number.isSafeInteger(bet) || bet <= 0) return usage();
  if (account(client, gid, me).wallet < bet || account(client, gid, target.id).wallet < bet) {
    return send(message, 'Erreur', `Il faut **${nf(bet)}** coins dans le portefeuille de chacun.`);
  }
  const msg = await send(message, title,
    `<@${target.id}>, acceptes-tu le duel de <@${me}> pour **${nf(bet)}** coins ?`,
    [row(button('yes', 'Accepter', ButtonStyle.Success), button('no', 'Refuser', ButtonStyle.Danger))], [target.id]);
  listen(msg, 30000, async (i, collector) => {
    if (i.user.id !== target.id) return whisper(i, 'Refusé', "Ce duel ne t'est pas destiné.");
    if (collector.ended) return;
    collector.stop('done');
    if (i.customId === 'no') return i.update(view(title, 'Duel refusé.'));
    const l = lock(client, gid, [me, target.id], bet);
    if (l.error) return i.update(view(title, l.error));
    // Si le début échoue, les deux mises sont rendues (settle ne paie qu'une fois).
    try { await start({ i, msg, bet, settle: l.settle, a: me, b: target.id }); } catch (e) { l.settle({ [me]: bet, [target.id]: bet }); throw e; }
  }, async reason => { if (reason !== 'done') await msg.edit(view(title, 'Demande expirée.')); });
}

const gunfight = ctx => duel(ctx, 'Gunfight', async ({ i, msg, bet, settle, a, b }) => {
  const shoot = off => [row(button('shoot', 'Tirer !', ButtonStyle.Danger, off))];
  await i.update(view('Gunfight', `<@${a}> contre <@${b}>\nPréparez-vous... Ne tirez qu'au signal.`, shoot(true)));
  await sleep(rand(3000, 7000));
  await msg.edit(view('Gunfight', '# FEU !', shoot(false)));
  listen(msg, 10000, async (x, collector) => {
    if (x.user.id !== a && x.user.id !== b) return whisper(x, 'Refusé', "Tu n'es pas dans ce duel.");
    if (collector.ended) return;
    collector.stop('done');
    settle({ [x.user.id]: bet * 2 });
    await x.update(view('Gunfight', `<@${x.user.id}> a tiré le premier et remporte **${nf(bet * 2)}** coins.`));
  }, async reason => {
    if (reason === 'done') return;
    settle({ [a]: bet, [b]: bet });
    await msg.edit(view('Gunfight', "Personne n'a tiré, mises rendues."));
  });
});

const pfc = ctx => duel(ctx, 'Pierre Feuille Ciseaux', async ({ i, msg, bet, settle, a, b }) => {
  const picks = {};
  const names = { pierre: 'Pierre', feuille: 'Feuille', ciseaux: 'Ciseaux' };
  const beats = { pierre: 'ciseaux', feuille: 'pierre', ciseaux: 'feuille' };
  const title = 'Pierre Feuille Ciseaux';
  await i.update(view(title, `<@${a}> contre <@${b}>\nChoisissez, chaque choix reste secret (20 secondes).`,
    [row(...Object.entries(names).map(([id, n]) => button(id, n)))]));
  listen(msg, 20000, async (x, collector) => {
    const id = x.user.id;
    if (id !== a && id !== b) return whisper(x, 'Refusé', "Tu n'es pas dans ce duel.");
    if (picks[id]) return whisper(x, title, 'Tu as déjà choisi.');
    picks[id] = x.customId;
    await whisper(x, title, `Tu as choisi **${names[x.customId]}**.`);
    if (picks[a] && picks[b]) collector.stop('done');
  }, async () => {
    const x = picks[a], y = picks[b];
    let result;
    if (!x || !y || x === y) {
      settle({ [a]: bet, [b]: bet });
      result = x && y ? `Égalité sur **${names[x]}**, mises rendues.` : "Un joueur n'a pas choisi, mises rendues.";
    } else {
      const winner = beats[x] === y ? a : b;
      settle({ [winner]: bet * 2 });
      result = `<@${a}> : **${names[x]}**\n<@${b}> : **${names[y]}**\n\n<@${winner}> remporte **${nf(bet * 2)}** coins.`;
    }
    await msg.edit(view(title, result));
  });
});

const puissance4 = ctx => duel(ctx, 'Puissance 4', async ({ i, msg, bet, settle, a, b }) => {
  const grid = Array.from({ length: 6 }, () => Array(7).fill(0));
  const pawns = ['.', 'X', 'O'];
  const players = [a, b];
  let turn = rand(0, 1);
  const board = () => `\`\`\`\n${grid.map(l => l.map(c => pawns[c]).join(' ')).join('\n')}\n1 2 3 4 5 6 7\n\`\`\``;
  const columns = () => {
    const make = list => row(...list.map(c => button(`col${c}`, String(c + 1), ButtonStyle.Primary, grid[0][c] !== 0)));
    return [make([0, 1, 2, 3]), make([4, 5, 6])];
  };
  const header = () => `${pawns[1]} <@${a}> contre ${pawns[2]} <@${b}> (mise ${bet})\nAu tour de <@${players[turn]}>\n\n${board()}`;
  const wins = (r, c) => [[0, 1], [1, 0], [1, 1], [1, -1]].some(([dr, dc]) => {
    let n = 1;
    for (const s of [1, -1]) for (let k = 1; grid[r + dr * k * s]?.[c + dc * k * s] === grid[r][c]; k++) n++;
    return n >= 4;
  });
  await i.update(view('Puissance 4', header(), columns()));
  const collector = listen(msg, 600000, async x => {
    if (!players.includes(x.user.id)) return whisper(x, 'Refusé', "Tu n'es pas dans cette partie.");
    if (x.user.id !== players[turn]) return whisper(x, 'Puissance 4', "Ce n'est pas ton tour.");
    if (collector.ended) return;
    const c = Number(x.customId.slice(3));
    let r = 5;
    while (r >= 0 && grid[r][c]) r--;
    if (r < 0) return whisper(x, 'Puissance 4', 'Colonne pleine.');
    grid[r][c] = turn + 1;
    let end = null;
    if (wins(r, c)) { settle({ [players[turn]]: bet * 2 }); end = `<@${players[turn]}> gagne **${nf(bet * 2)}** coins.`; }
    else if (grid[0].every(Boolean)) { settle({ [a]: bet, [b]: bet }); end = 'Match nul, mises rendues.'; }
    if (end) { collector.stop('done'); return x.update(view('Puissance 4', `${end}\n\n${board()}`)); }
    turn = 1 - turn;
    collector.resetTimer({ time: 600000 });
    await x.update(view('Puissance 4', header(), columns()));
  }, async reason => {
    if (reason === 'done') return;
    // Celui qui ne joue plus perd la partie
    const winner = players[1 - turn];
    settle({ [winner]: bet * 2 });
    await msg.edit(view('Puissance 4', `Temps écoulé, <@${winner}> gagne **${nf(bet * 2)}** coins.\n\n${board()}`));
  });
});

module.exports = { slots, roulette, blackjack, gunfight, pfc, puissance4 };
