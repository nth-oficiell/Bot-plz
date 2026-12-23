const { StringSelectMenuBuilder, UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { shop, view, send, whisper, row, rand, stamp, cap, listen } = require('./ui');
const { account, save, produce, drugPrice } = require('./store');
const teams = require('./teams');

const select = (id, placeholder, options) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options));
const customItems = ctx => ((ctx.client.db.shop ??= {})[ctx.gid] ??= []);
const owned = bats => Object.keys(shop.batiments).map(n => `**${cap(n)}** : ${bats.includes(n) ? 'possédé' : 'non possédé'}`).join('\n');

// Menu réservé à l'auteur de la commande
async function menu(ctx, render, onPick) {
  const msg = await ctx.message.reply(render());
  listen(msg, 120000, async i => {
    if (i.user.id !== ctx.me) return whisper(i, 'Refusé', "Ce menu n'est pas à toi.");
    const result = await onPick(i);
    if (result === false) return;
    if (!i.deferred && !i.replied) await i.update(render());
    else await msg.edit(render());
    if (result) await whisper(i, ...result);
  }, async () => {
    const final = render();
    for (const c of final.components[0].components) {
      for (const item of c.components ?? []) item.setDisabled?.(true);
    }
    await msg.edit(final);
  });
}

// Achat commun à la commande buy et au menu : renvoie [titre, texte]
function purchase(ctx, name) {
  const a = account(ctx.client, ctx.gid, ctx.me);
  produce(a);
  const custom = customItems(ctx).find(i => i.name.toLowerCase() === name);
  const bat = Object.hasOwn(shop.batiments, name) ? shop.batiments[name] : null;
  const price = custom?.price ?? bat?.prix ?? (name === 'antirob' ? shop.antirob.prix : name === 'wagon' ? shop.wagon.prix : null);
  if (price === null) return ['Erreur', 'Article introuvable.'];
  if (bat && !custom && a.bats.includes(name)) return ['Erreur', `Tu as déjà le bâtiment **${name}**.`];
  if (name === 'wagon' && !custom && a.wagon > 0) return ['Erreur', 'Ton wagon est encore utilisable.'];
  if (a.wallet < price) return ['Erreur', `Il te faut **${price}** coins dans ton portefeuille.`];
  a.wallet -= price;
  let detail = '';
  if (custom) (a.items ??= []).push(custom.name);
  else if (bat) a.bats.push(name);
  else if (name === 'wagon') { a.wagon = shop.wagon.utilisations; detail = ` Tu peux miner ${a.wagon} fois avec la commande mine.`; }
  else { a.antirob = Math.max(Date.now(), a.antirob ?? 0) + shop.antirob.heures * 3600000; detail = ` Protection jusqu'à ${stamp(a.antirob)}.`; }
  save(ctx.client);
  return ['Achat', `Tu as acheté **${custom?.name ?? name}** pour **${price}** coins.${detail}`];
}

const offers = ctx => [
  ...Object.entries(shop.batiments).map(([n, b]) => ({ label: cap(n), value: n, description: `${b.prix} coins | +${b.gain} par cycle` })),
  { label: 'Anti-rob', value: 'antirob', description: `${shop.antirob.prix} coins | ${shop.antirob.heures} h de protection` },
  { label: 'Wagon', value: 'wagon', description: `${shop.wagon.prix} coins | ${shop.wagon.utilisations} minages` },
  ...customItems(ctx).map(i => ({ label: i.name, value: i.name.toLowerCase(), description: `${i.price} coins` }))
].filter((o, index, all) => all.findIndex(x => x.value === o.value) === index).slice(0, 25);

const buyMenu = ctx => select('buy', 'Acheter un article', offers(ctx));

function shopCommand(ctx) {
  const list = o => Object.entries(o).map(([n, v]) => `**${cap(n)}** : ${v.rep} rep, ${v.info}`).join('\n');
  const body = () => [
    '### Bâtiments', ...Object.entries(shop.batiments).map(([n, b]) => `**${cap(n)}** : ${b.prix} coins, +${b.gain} toutes les ${shop.cycleMinutes} min`),
    '### Objets', `**Anti-rob** : ${shop.antirob.prix} coins`, `**Wagon** : ${shop.wagon.prix} coins`,
    ...(customItems(ctx).length ? ['### Articles du serveur', ...customItems(ctx).map(i => `**${i.name}** : ${i.price} coins`)] : []),
    `### Métiers (\`${ctx.p}job\`)`, list(shop.metiers),
    `### Capacités (\`${ctx.p}mobil\`)`, list(shop.capacites)
  ].join('\n');
  return menu(ctx, () => view('Boutique', body(), [buyMenu(ctx)]), async i => purchase(ctx, i.values[0]));
}

function buy(ctx) {
  const name = ctx.args.join(' ').toLowerCase().replace('anti-rob', 'antirob');
  if (name) return send(ctx.message, ...purchase(ctx, name));
  return menu(ctx, () => view('Acheter', `Portefeuille : **${account(ctx.client, ctx.gid, ctx.me).wallet}** coins`, [buyMenu(ctx)]),
    async i => purchase(ctx, i.values[0]));
}

function batiment(ctx) {
  const a = () => account(ctx.client, ctx.gid, ctx.me);
  const render = () => {
    const acc = a();
    produce(acc);
    const filled = Math.min(5, Math.floor(acc.entrepot / shop.entrepotMax * 5));
    const actions = [{ label: 'Récolter', value: 'collect', description: "Vider l'entrepôt" },
      ...acc.bats.filter(n => shop.batiments[n]).map(n => ({ label: `Vendre : ${cap(n)}`, value: `sell-${n}`, description: `Reprise : ${Math.floor(shop.batiments[n].prix / 2)} coins` }))];
    return view('Entrepôt', `**${acc.entrepot} / ${shop.entrepotMax}** coins\n[${'#'.repeat(filled)}${'-'.repeat(5 - filled)}]\n\n${owned(acc.bats)}`,
      [select('bat', 'Faire une action', actions)]);
  };
  return menu(ctx, render, async i => {
    const acc = a();
    produce(acc);
    const v = i.values[0];
    if (v === 'collect') {
      const n = acc.entrepot;
      if (!n) return ['Entrepôt', "L'entrepôt est vide."];
      acc.wallet += n;
      acc.entrepot = 0;
      save(ctx.client);
      return ['Entrepôt', `Tu récupères **${n}** coins.`];
    }
    const name = v.slice(5);
    if (!acc.bats.includes(name)) return ['Erreur', "Tu n'as plus ce bâtiment."];
    const n = Math.floor(shop.batiments[name].prix / 2);
    acc.bats = acc.bats.filter(b => b !== name);
    acc.wallet += n;
    save(ctx.client);
    return ['Vente', `**${cap(name)}** vendu pour **${n}** coins.`];
  });
}

function takeRole(ctx, type, name) {
  const list = type === 'metier' ? shop.metiers : shop.capacites;
  if (!Object.hasOwn(list, name)) return ['Erreur', 'Choix introuvable.'];
  const a = account(ctx.client, ctx.gid, ctx.me);
  if (a[type] === name) return ['Erreur', `Tu es déjà **${name}**.`];
  if (a.rep < list[name].rep) return ['Erreur', `Il te faut **${list[name].rep}** réputations (tu en as ${a.rep}).`];
  a.rep -= list[name].rep;
  a[type] = name;
  save(ctx.client);
  return ['Bravo', `Tu es maintenant **${name}** : ${list[name].info}.`];
}

function job(ctx) {
  const name = ctx.args[0]?.toLowerCase();
  if (name) return send(ctx.message, ...takeRole(ctx, 'metier', name));
  const render = () => view('Métiers', Object.entries(shop.metiers).map(([n, m]) => `**${cap(n)}** : ${m.rep} rep\n${m.info}`).join('\n\n'),
    [select('job', 'Choisir un métier', Object.keys(shop.metiers).map(n => ({ label: cap(n), value: n })))]);
  return menu(ctx, render, async i => takeRole(ctx, 'metier', i.values[0]));
}

function rep(ctx) {
  const { message, client, gid, me, target } = ctx;
  if (!target || target.id === me) return send(message, 'Erreur', `\`${ctx.p}rep @membre\``);
  const a = account(client, gid, me);
  const next = (a.lastRep ?? 0) + 12 * 3600000;
  if (next > Date.now()) return send(message, 'Patiente', `Reviens ${stamp(next)}.`);
  a.lastRep = Date.now();
  account(client, gid, target.id).rep++;
  save(client);
  return send(message, 'Réputation', `Tu as donné **1** réputation à ${target}.`);
}

function mine(ctx) {
  const a = account(ctx.client, ctx.gid, ctx.me);
  if (a.wagon <= 0) return send(ctx.message, 'Erreur', `Achète un wagon : \`${ctx.p}buy wagon\``);
  const next = (a.lastMine ?? 0) + 60000;
  if (next > Date.now()) return send(ctx.message, 'Patiente', `Reviens ${stamp(next)}.`);
  const roll = rand(1, 100);
  const ore = roll <= 50 ? 'charbon' : roll <= 80 ? 'fer' : roll <= 96 ? 'or' : 'diamant';
  const n = rand(1, 3) * (a.metier === 'mineur' ? 2 : 1);
  a.minerais[ore] = (a.minerais[ore] ?? 0) + n;
  a.wagon--;
  a.lastMine = Date.now();
  save(ctx.client);
  return send(ctx.message, 'Mine', `Tu trouves **${n} ${ore}**.\nMinages restants : **${a.wagon}**`);
}

function wagon(ctx) {
  const a = () => account(ctx.client, ctx.gid, ctx.me);
  const render = () => {
    const acc = a();
    const stock = Object.entries(shop.minerais).map(([n, price]) => `**${cap(n)}** : ${acc.minerais[n] ?? 0} (${price} coins l'unité)`).join('\n');
    const sellable = Object.keys(shop.minerais).filter(n => acc.minerais[n] > 0);
    return view('Wagon', `${stock}\n\nMinages restants : **${acc.wagon}**`,
      sellable.length ? [select('ore', 'Vendre un minerai', sellable.map(n => ({ label: cap(n), value: n })))] : []);
  };
  return menu(ctx, render, async i => {
    const ore = i.values[0];
    const id = `ore-${i.id}`;
    await i.showModal(new ModalBuilder().setCustomId(id).setTitle(`Vendre : ${cap(ore)}`).addComponents(
      row(new TextInputBuilder().setCustomId('qty').setLabel('Quantité (ou all)').setStyle(TextInputStyle.Short).setRequired(true))));
    const answer = await i.awaitModalSubmit({ time: 60000, filter: m => m.customId === id }).catch(() => null);
    if (!answer) return false;
    const acc = a();
    const have = acc.minerais[ore] ?? 0;
    const raw = answer.fields.getTextInputValue('qty').trim().toLowerCase();
    const n = raw === 'all' ? have : /^\d+$/.test(raw) ? Number(raw) : 0;
    let message = `Quantité invalide (tu as ${have} ${ore}).`;
    if (n > 0 && n <= have) {
      acc.minerais[ore] = have - n;
      acc.wallet += n * shop.minerais[ore];
      save(ctx.client);
      message = `Tu vends **${n} ${ore}** pour **${n * shop.minerais[ore]}** coins.`;
    }
    await whisper(answer, 'Wagon', message);
    await answer.message?.edit(render()).catch(() => {});
    return false;
  });
}

function recolt(ctx) {
  const a = account(ctx.client, ctx.gid, ctx.me);
  if (a.capacite !== 'cultivateur') return send(ctx.message, 'Refusé', `Il faut la capacité **cultivateur** (\`${ctx.p}mobil\`).`);
  const next = (a.lastRecolt ?? 0) + shop.drogue.cooldownRecolteMin * 60000;
  if (next > Date.now()) return send(ctx.message, 'Patiente', `Reviens ${stamp(next)}.`);
  const n = rand(shop.drogue.recolteMin, shop.drogue.recolteMax);
  a.drugs += n;
  a.lastRecolt = Date.now();
  save(ctx.client);
  return send(ctx.message, 'Récolte', `Tu récoltes **${n}** pilules.`);
}

function mobil(ctx) {
  const a = () => account(ctx.client, ctx.gid, ctx.me);
  let giving = false;
  const render = () => {
    const apps = [
      ['Bourse', 'bourse', 'Cours actuel'], ['Drugs', 'drugs', 'Ton stock'], ['Contacts', 'sell', 'Tout vendre'],
      ['Téléphone', 'tel', 'Donner 1 pilule'], ['Twitter', 'cultivateur', 'Devenir cultivateur'],
      ['Messages', 'blanchisseur', 'Devenir blanchisseur'], ['Reddit', 'quit', 'Abandonner ta capacité']
    ];
    const rows = [select('phone', 'Ouvrir une application', apps.map(([label, value, description]) => ({ label, value, description })))];
    if (giving) rows.push(row(new UserSelectMenuBuilder().setCustomId('give').setPlaceholder('À qui envoyer 1 pilule ?')));
    return view(`Téléphone de ${ctx.message.author.username}`, `Capacité : **${a().capacite ?? 'aucune'}**`, rows);
  };
  return menu(ctx, render, async i => {
    const acc = a();
    if (i.customId === 'give') {
      const user = i.users.first();
      if (!user || user.bot || user.id === ctx.me) return ['Erreur', 'Membre invalide.'];
      if (acc.drugs < 1) return ['Erreur', "Tu n'as pas de pilules."];
      acc.drugs--;
      account(ctx.client, ctx.gid, user.id).drugs++;
      giving = false;
      save(ctx.client);
      return ['Téléphone', `Tu as donné **1** pilule à ${user}.`];
    }
    const v = i.values[0];
    giving = v === 'tel';
    if (v === 'tel') return null;
    if (v === 'bourse') return ['Bourse', `La pilule vaut **${drugPrice()}** coins (change chaque heure).`];
    if (v === 'drugs') return ['Stock', `Tu as **${acc.drugs}** pilules.`];
    if (v === 'cultivateur' || v === 'blanchisseur') return takeRole(ctx, 'capacite', v);
    if (v === 'quit') {
      if (!acc.capacite) return ['Erreur', "Tu n'as pas de capacité."];
      const old = acc.capacite;
      delete acc.capacite;
      save(ctx.client);
      return ['Téléphone', `Tu as abandonné la capacité **${old}**.`];
    }
    if (acc.capacite !== 'blanchisseur') return ['Refusé', 'Il faut la capacité **blanchisseur**.'];
    if (acc.drugs < 1) return ['Erreur', "Tu n'as pas de pilules."];
    const next = (acc.lastSell ?? 0) + shop.drogue.cooldownVenteMin * 60000;
    if (next > Date.now()) return ['Patiente', `Reviens ${stamp(next)}.`];
    const n = acc.drugs, gain = n * drugPrice();
    acc.drugs = 0;
    acc.wallet += gain;
    acc.lastSell = Date.now();
    save(ctx.client);
    return ['Vente', `Tu vends **${n}** pilules pour **${gain}** coins.`];
  });
}

function profil(ctx) {
  if (ctx.args[0] && !ctx.target) return send(ctx.message, 'Erreur', 'Utilisateur introuvable.');
  const user = ctx.target ?? ctx.message.author;
  const a = account(ctx.client, ctx.gid, user.id);
  produce(a);
  const count = {};
  for (const n of a.items ?? []) count[n] = (count[n] ?? 0) + 1;
  const team = teams.teamOf(ctx.client, ctx.gid, user.id);
  return send(ctx.message, `Profil de ${user.username}`, [
    `Portefeuille : **${a.wallet}** | Banque : **${a.bank}**`,
    `Réputation : **${a.rep}** | Drogue : **${a.drugs}**`,
    `Métier : **${a.metier ?? 'aucun'}** | Capacité : **${a.capacite ?? 'aucune'}**`,
    `Anti-rob : ${a.antirob > Date.now() ? `actif, fin ${stamp(a.antirob)}` : 'inactif'}`,
    `Team : ${team ? `**${team.name}**` : 'aucune'}`,
    '### Bâtiments', owned(a.bats), `Entrepôt : **${a.entrepot} / ${shop.entrepotMax}**`,
    '### Inventaire', Object.entries(count).map(([n, c]) => `${n} x${c}`).join('\n') || 'Vide.'
  ].join('\n'));
}

module.exports = { shop: shopCommand, buy, batiment, job, rep, mine, wagon, recolt, mobil, profil };
