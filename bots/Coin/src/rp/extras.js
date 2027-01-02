const { view, send, whisper, button, row, rand, stamp, amountOf, listen, ButtonStyle, nf } = require('./ui');
const { account, lock, save } = require('./store');

const MIN = 60000;
const err = (ctx, text) => send(ctx.message, 'Erreur', text);
const me = ctx => account(ctx.client, ctx.gid, ctx.me);
const other = ctx => (ctx.target && ctx.target.id !== ctx.me ? account(ctx.client, ctx.gid, ctx.target.id) : null);

// Vrai si l'attente est finie ; sinon répond et renvoie faux.
function ready(ctx, key, minutes) {
  const left = (me(ctx).cd?.[key] ?? 0) - Date.now();
  if (left > 0) { send(ctx.message, 'Patiente', `Reviens ${stamp(Date.now() + left)}.`); return false; }
  (me(ctx).cd ??= {})[key] = Date.now() + minutes * MIN;
  return true;
}
function free(ctx) {
  const until = me(ctx).jail ?? 0;
  if (until <= Date.now()) return true;
  send(ctx.message, 'Prison', `Tu es en prison, sortie ${stamp(until)}. Paie avec \`${ctx.p}caution\`.`);
  return false;
}

// Coup illégal : gain ou prison de 15 minutes.
function heist(key, title, minutes, chance, min, max) {
  return ctx => {
    if (!free(ctx) || !ready(ctx, key, minutes)) return;
    const a = me(ctx);
    let text;
    if (Math.random() < chance) {
      const n = rand(min, max);
      a.wallet += n;
      text = `Coup réussi : **+${nf(n)}** coins.`;
    } else {
      a.jail = Date.now() + 15 * MIN;
      text = `Tu te fais arrêter. Sortie ${stamp(a.jail)}.`;
    }
    save(ctx.client);
    return send(ctx.message, title, text);
  };
}

function arnaque(ctx) {
  const v = other(ctx);
  if (!v) return err(ctx, `\`${ctx.p}arnaque @membre\``);
  if (v.wallet < 100) return err(ctx, 'Ce membre a moins de 100 coins sur lui.');
  if (!free(ctx) || !ready(ctx, 'arnaque', 120)) return;
  const a = me(ctx);
  let text;
  if (Math.random() < 0.4) {
    const n = rand(1, Math.floor(v.wallet * 0.15));
    v.wallet -= n; a.wallet += n;
    text = `Il tombe dans le piège : **+${nf(n)}** coins.`;
  } else {
    const n = Math.min(a.wallet, 150);
    a.wallet -= n;
    text = `Arnaque repérée : **-${nf(n)}** coins d'amende.`;
  }
  save(ctx.client);
  return send(ctx.message, 'Arnaque', text);
}

function prison(ctx) {
  const until = me(ctx).jail ?? 0;
  return send(ctx.message, 'Prison', until > Date.now() ? `Sortie ${stamp(until)}. Caution : **500** coins.` : 'Tu es libre.');
}
function caution(ctx) {
  const a = me(ctx);
  if ((a.jail ?? 0) <= Date.now()) return err(ctx, "Tu n'es pas en prison.");
  if (a.wallet < 500) return err(ctx, 'La caution coûte **500** coins.');
  a.wallet -= 500; a.jail = 0; save(ctx.client);
  return send(ctx.message, 'Caution', 'Tu es libre.');
}

function slut(ctx) {
  if (!ready(ctx, 'slut', 60)) return;
  const a = me(ctx);
  const win = Math.random() < 0.65;
  const n = win ? rand(100, 400) : Math.min(a.wallet, rand(50, 200));
  a.wallet += win ? n : -n;
  save(ctx.client);
  return send(ctx.message, 'Petit boulot risqué', win ? `Tu gagnes **${nf(n)}** coins.` : `Amende : **-${nf(n)}** coins.`);
}

// Trois cartes, une gagnante : mise triplée.
function gift(ctx) {
  const bet = amountOf(ctx.args[0], me(ctx).wallet);
  if (bet <= 0) return err(ctx, `\`${ctx.p}gift mise\``);
  const l = lock(ctx.client, ctx.gid, [ctx.me], bet);
  if (l.error) return err(ctx, l.error);
  const good = rand(0, 2);
  const cards = row(...[0, 1, 2].map(i => button(`gift_${i}`, `Carte ${i + 1}`)));
  return ctx.message.reply(view('Trois cartes', `Mise : **${nf(bet)}** coins. Choisis une carte.`, [cards])).then(msg => {
    let done = false;
    listen(msg, 30000, async (i, c) => {
      if (i.user.id !== ctx.me) return whisper(i, 'Refusé', "Ce n'est pas ta partie.");
      done = true; c.stop();
      const win = i.customId === `gift_${good}`;
      l.settle({ [ctx.me]: win ? bet * 3 : 0 });
      await i.update(view('Trois cartes', win ? `Gagné : **+${nf(bet * 2)}** coins.` : `Perdu : la bonne carte était la ${good + 1}.`, []));
    }, async () => {
      if (done) return;
      l.settle({ [ctx.me]: bet });
      await msg.edit(view('Trois cartes', 'Temps écoulé : mise rendue.', []));
    });
  }, e => { l.settle({ [ctx.me]: bet }); throw e; });
}

// Premier à cliquer : rafle les coins.
function drop(ctx) {
  const n = amountOf(ctx.args[0], me(ctx).wallet);
  if (n <= 0) return err(ctx, `\`${ctx.p}drop montant\``);
  const l = lock(ctx.client, ctx.gid, [ctx.me], n);
  if (l.error) return err(ctx, l.error);
  return ctx.message.reply(view('Drop', `**${nf(n)}** coins à récupérer !`, [row(button('drop_take', 'Récupérer', ButtonStyle.Success))])).then(msg => {
    let done = false;
    listen(msg, 60000, async (i, c) => {
      if (done) return;
      done = true; c.stop();
      l.settle({});
      account(ctx.client, ctx.gid, i.user.id).wallet += n;
      save(ctx.client);
      await i.update(view('Drop', `<@${i.user.id}> rafle **${nf(n)}** coins.`, []));
    }, async () => {
      if (done) return;
      l.settle({ [ctx.me]: n });
      await msg.edit(view('Drop', 'Personne : les coins sont rendus.', []));
    });
  }, e => { l.settle({ [ctx.me]: n }); throw e; });
}

// Épargne : 2 % par jour, sur 7 jours maximum sans passage.
function livret(ctx) {
  const a = me(ctx);
  a.livret ??= 0;
  const days = a.livretAt ? Math.min(7, Math.floor((Date.now() - a.livretAt) / 86400000)) : 0;
  if (days > 0) a.livret = Math.min(1e12, a.livret + Math.floor(Math.min(a.livret, 100000 * (1 + (a.bankLevel ?? 0))) * 0.02 * days));
  if (!a.livretAt || days > 0) a.livretAt = Date.now();
  const [action, raw] = ctx.args;
  if (action === 'dep' || action === 'with') {
    const n = amountOf(raw, action === 'dep' ? a.wallet : a.livret);
    if (n <= 0 || n > (action === 'dep' ? a.wallet : a.livret)) return err(ctx, 'Montant invalide.');
    if (action === 'dep') { a.wallet -= n; a.livret += n; a.livretAt = Date.now(); } else { a.livret -= n; a.wallet += n; }
  }
  save(ctx.client);
  return send(ctx.message, 'Livret', `Solde : **${nf(a.livret)}** coins (+2 % par jour)\n\`${ctx.p}livret dep|with montant|all\``);
}

function cooldown(ctx) {
  const a = me(ctx);
  const lines = Object.entries(a.cd ?? {}).filter(([, t]) => t > Date.now()).map(([k, t]) => `\`${k}\` ${stamp(t)}`);
  if (a.daily && a.daily + 86400000 > Date.now()) lines.push(`\`daily\` ${stamp(a.daily + 86400000)}`);
  return send(ctx.message, 'Attentes', lines.join('\n') || 'Tout est disponible.');
}

function badges(ctx) {
  const a = ctx.target ? account(ctx.client, ctx.gid, ctx.target.id) : me(ctx);
  const total = a.wallet + a.bank;
  const list = [[total >= 1000, 'Économe'], [total >= 100000, 'Riche'], [total >= 1000000, 'Millionnaire'],
    [(a.bestStreak ?? 0) >= 7, 'Fidèle (7 jours)'], [(a.rep ?? 0) >= 10, 'Populaire'], [a.bats.length >= 3, 'Bâtisseur']];
  return send(ctx.message, 'Badges', list.filter(([ok]) => ok).map(([, n]) => `• ${n}`).join('\n') || 'Aucun badge pour le moment.');
}

// Administration (owners et rôles autorisés)
function admin(kind) {
  return ctx => {
    if (!ctx.hasPerm) return send(ctx.message, 'Refusé', "Tu n'as pas la permission.");
    const n = amountOf(ctx.args[1], 0);
    if (!ctx.target || !Number.isSafeInteger(n) || (kind === 'take' && n <= 0) || !/^\d+$/.test(ctx.args[1] ?? '')) {
      return err(ctx, `\`${ctx.p}${kind} @membre montant\``);
    }
    const a = account(ctx.client, ctx.gid, ctx.target.id);
    if (kind === 'setmoney') a.wallet = n;
    else if (kind === 'setbank') a.bank = n;
    else a.wallet = Math.max(0, a.wallet - n);
    save(ctx.client);
    return send(ctx.message, 'Coins', `<@${ctx.target.id}> : poche **${a.wallet}**, banque **${a.bank}**.`);
  };
}
function blacklist(add) {
  return ctx => {
    if (!ctx.hasPerm) return send(ctx.message, 'Refusé', "Tu n'as pas la permission.");
    const all = ((ctx.client.db.blacklist ??= {})[ctx.gid] ??= []);
    if (!ctx.target) return send(ctx.message, 'Blacklist', all.map(id => `<@${id}>`).join('\n') || 'Personne.');
    if (ctx.target.id === ctx.me) return err(ctx, 'Pas toi-même.');
    const i = all.indexOf(ctx.target.id);
    if (add && i < 0) all.push(ctx.target.id);
    if (!add && i >= 0) all.splice(i, 1);
    save(ctx.client);
    return send(ctx.message, 'Blacklist', `<@${ctx.target.id}> ${add ? 'ne peut plus utiliser le bot.' : 'peut à nouveau utiliser le bot.'}`);
  };
}

module.exports = {
  casse: heist('casse', 'Casse', 90, 0.55, 250, 700),
  carjack: heist('carjack', 'Carjacking', 180, 0.45, 600, 1500),
  fourgon: heist('fourgon', 'Fourgon blindé', 360, 0.25, 2000, 6000),
  arnaque, prison, caution, slut, gift, drop, livret, cooldown, badges,
  take: admin('take'), setmoney: admin('setmoney'), setbank: admin('setbank'),
  blacklist: blacklist(true), unblacklist: blacklist(false),
};
