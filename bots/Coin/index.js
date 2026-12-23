const {
  Client, GatewayIntentBits, Events, MessageFlags, ContainerBuilder, TextDisplayBuilder,
  SeparatorBuilder, StringSelectMenuBuilder, ActionRowBuilder,
  MediaGalleryBuilder, MediaGalleryItemBuilder
} = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config.json');

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
});

// ---------- Données ----------
const file = name => path.join(__dirname, name);
function load(name, def) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return def; throw e; }
}
function save(name, data) {
  fs.writeFileSync(file(name + '.tmp'), JSON.stringify(data, null, 2));
  fs.renameSync(file(name + '.tmp'), file(name));
}
const sub = load('subscription.json', { expireAt: 0 });
const db = load('data.json', { owners: [], perms: {}, users: {} });
const saveDb = () => save('data.json', db);
const account = (guild, id) => (db.users[`${guild}-${id}`] ??= { wallet: 0, bank: 0, daily: 0, work: 0 });

// ---------- Affichage (Components V2, sans couleur) ----------
const V2 = MessageFlags.IsComponentsV2;
const text = content => new TextDisplayBuilder().setContent(content);
function box(title, body) {
  return new ContainerBuilder()
    .addTextDisplayComponents(text(`## ${title}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(body));
}
const reply = (message, title, body) =>
  message.reply({ components: [box(title, body)], flags: V2, allowedMentions: { parse: [] } });

// ---------- Help ----------
const p = config.prefix;
const HELP = {
  owner: ['Owner', [
    ['owner @membre', 'Ajoute un owner (créateur)'], ['unowner @membre', 'Retire un owner (créateur)'],
    ['owners', 'Liste les owners'], ['addmonth', 'Ajoute 1 mois d'abonnement (créateur)'],
    ['resetcoins @membre', 'Remet un compte à zéro'],
    ['clearowners', 'Retire tous les owners (créateur)'], ['serverlist', 'Liste les serveurs du bot']]],
  permission: ['Permission', [
    ['setperm @role', 'Autorise un rôle à gérer les coins'], ['delperm @role', 'Retire cette autorisation'],
    ['perms', 'Liste les rôles autorisés'], ['addcoins @membre montant', 'Ajoute des coins'],
    ['removecoins @membre montant', 'Retire des coins']]],
  coin: ['Coin', [
    ['balance [@membre]', 'Voir le solde'], ['daily', 'Récompense quotidienne'], ['work', 'Travailler (1 fois par heure)'],
    ['pay @membre montant', 'Donner des coins'], ['dep montant|all', 'Déposer en banque'],
    ['with montant|all', 'Retirer de la banque'], ['coinflip montant pile|face', 'Pile ou face'],
    ['leaderboard', 'Classement du serveur'], ['weekly', 'Récompense de la semaine'],
    ['beg', 'Mendier (toutes les 5 minutes)'], ['crime', 'Tenter un coup risqué (toutes les 2 heures)'],
    ['rob @membre', 'Voler un portefeuille (toutes les 2 heures)']]],
  jeux: ['Jeux', [['slots montant', 'Machine à sous'], ['dice montant', 'Ton dé contre celui du bot'],
    ['roulette montant rouge|noir|vert', 'Roulette']]],
  boutique: ['Boutique', [['shop', 'Voir la boutique'], ['buy nom', 'Acheter un article'], ['inventory [@membre]', 'Voir un inventaire'],
    ['additem prix nom', 'Ajouter un article (permission)'], ['delitem nom', 'Retirer un article (permission)']]],
  public: ['Public', [['avatar [@membre]', 'Photo de profil'], ['userinfo [@membre]', 'Informations d'un membre'],
    ['serverinfo', 'Informations du serveur'], ['latence', 'Latence du bot']]]
};
function helpView(key, userId) {
  const body = key
    ? HELP[key][1].map(([c, d]) => `\`${p}${c}\` - ${d}`).join('\n')
    : `Choisis une catégorie dans le menu.\n\nSupport : ${config.support}\nInvitation : ${config.invite}`;
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`help:${userId}`)
    .setPlaceholder('Choisir une catégorie')
    .addOptions(Object.entries(HELP).map(([value, [label]]) => ({ label, value, default: value === key })));
  return box(key ? HELP[key][0] : 'Help - Bot Coin', body)
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(menu));
}

client.on(Events.InteractionCreate, async i => {
  if (!i.isStringSelectMenu() || !i.customId.startsWith('help:')) return;
  try {
    if (i.customId !== `help:${i.user.id}`) {
      return await i.reply({ content: `Fais \`${p}help\` pour avoir ton propre menu.`, flags: MessageFlags.Ephemeral });
    }
    await i.update({ components: [helpView(i.values[0], i.user.id)], flags: V2 });
  } catch (e) { console.error(e); }
});

// ---------- Commandes ----------
const amountOf = (raw, max) => (raw === 'all' ? max : /^\d+$/.test(raw ?? '') ? Number(raw) : 0);
const wait = ms => `<t:${Math.ceil((Date.now() + ms) / 1000)}:R>`;
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

async function run(message) {
  if (!message.guild || message.author.bot || !message.content.startsWith(p)) return;
  const args = message.content.slice(p.length).trim().split(/\s+/);
  const command = args.shift().toLowerCase();
  const me = message.author.id;
  const gid = message.guild.id;
  const isCreator = me === config.creatorID;
  const isOwner = isCreator || db.owners.includes(me);
  const rolesPerm = db.perms[gid] ?? [];
  const hasPerm = isOwner || message.member?.roles.cache.some(r => rolesPerm.includes(r.id));
  const no = () => reply(message, 'Refusé', "Tu n'as pas la permission.");

  if (command === 'addmonth') {
    if (!isCreator) return no();
    sub.expireAt = Math.max(sub.expireAt, Date.now()) + 30 * 86400000;
    save('subscription.json', sub);
    return reply(message, 'Abonnement prolongé', `Expire <t:${Math.floor(sub.expireAt / 1000)}:F>`);
  }
  const known = Object.values(HELP).flatMap(([, list]) => list.map(([c]) => c.split(' ')[0]));
  if (!known.includes(command) && command !== 'help') return;
  if (sub.expireAt !== 0 && Date.now() > sub.expireAt) return reply(message, 'Abonnement expiré', 'Contacte le créateur du bot.');

  if (command === 'help') {
    return message.reply({ components: [helpView(null, me)], flags: V2, allowedMentions: { parse: [] } });
  }

  const target = message.mentions.users.filter(u => !u.bot).find(u => args[0]?.includes(u.id));
  const role = message.mentions.roles.first();

  // Owner
  if (command === 'owner' || command === 'unowner') {
    if (!isCreator) return no();
    if (!target) return reply(message, 'Erreur', 'Mentionne un membre.');
    db.owners = db.owners.filter(id => id !== target.id);
    if (command === 'owner') db.owners.push(target.id);
    saveDb();
    return reply(message, 'Owners', `${target} ${command === 'owner' ? 'est maintenant owner.' : "n'est plus owner."}`);
  }
  if (command === 'owners') {
    if (!isOwner) return no();
    return reply(message, 'Owners', db.owners.map(id => `<@${id}>`).join('\n') || 'Aucun owner.');
  }
  if (command === 'resetcoins') {
    if (!isOwner) return no();
    if (!target) return reply(message, 'Erreur', 'Mentionne un membre.');
    delete db.users[`${gid}-${target.id}`];
    saveDb();
    return reply(message, 'Reset', `Compte de ${target} remis à zéro.`);
  }

  // Permission
  if (command === 'setperm' || command === 'delperm') {
    if (!isOwner) return no();
    if (!role) return reply(message, 'Erreur', 'Mentionne un rôle.');
    db.perms[gid] = rolesPerm.filter(id => id !== role.id);
    if (command === 'setperm') db.perms[gid].push(role.id);
    saveDb();
    return reply(message, 'Permissions', `${role} ${command === 'setperm' ? 'peut gérer les coins.' : 'ne peut plus gérer les coins.'}`);
  }
  if (command === 'perms') {
    if (!hasPerm) return no();
    return reply(message, 'Permissions', rolesPerm.map(id => `<@&${id}>`).join('\n') || 'Aucun rôle autorisé.');
  }
  if (command === 'addcoins' || command === 'removecoins') {
    if (!hasPerm) return no();
    const n = amountOf(args[1], 0);
    if (!target || n <= 0 || n > 1e9) return reply(message, 'Erreur', `\`${p}${command} @membre montant\``);
    const acc = account(gid, target.id);
    acc.wallet = command === 'addcoins' ? acc.wallet + n : Math.max(0, acc.wallet - n);
    saveDb();
    return reply(message, 'Coins', `Portefeuille de ${target} : **${acc.wallet}** coins.`);
  }

  if (command === 'clearowners') {
    if (!isCreator) return no();
    db.owners = [];
    saveDb();
    return reply(message, 'Owners', 'Tous les owners ont été retirés.');
  }
  if (command === 'serverlist') {
    if (!isOwner) return no();
    return reply(message, 'Serveurs', client.guilds.cache.map(g => `${g.name} - ${g.memberCount} membres`).join('\n').slice(0, 3500));
  }

  // Public
  const who = target ?? message.author;
  if (command === 'latence') return reply(message, 'Latence', `**${Math.max(0, Math.round(client.ws.ping))} ms**`);
  if (command === 'avatar') {
    const url = who.displayAvatarURL({ size: 1024 });
    const view = box('Avatar', `${who}`).addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url)));
    return message.reply({ components: [view], flags: V2, allowedMentions: { parse: [] } });
  }
  if (command === 'userinfo') {
    const member = await message.guild.members.fetch(who.id);
    return reply(message, 'Informations', `${who}\nID : ${who.id}\nCompte créé : <t:${Math.floor(who.createdTimestamp / 1000)}:D>\nArrivé : <t:${Math.floor(member.joinedTimestamp / 1000)}:D>`);
  }
  if (command === 'serverinfo') {
    const g = message.guild;
    return reply(message, 'Serveur', `${g.name}\nMembres : **${g.memberCount}**\nBoosts : **${g.premiumSubscriptionCount ?? 0}**\nCréé : <t:${Math.floor(g.createdTimestamp / 1000)}:D>`);
  }

  // Boutique
  const shop = ((db.shop ??= {})[gid] ??= []);
  if (command === 'shop') return reply(message, 'Boutique', shop.map(i => `**${i.name}** - ${i.price} coins`).join('\n') || 'La boutique est vide.');
  if (command === 'additem') {
    if (!hasPerm) return no();
    const price = amountOf(args[0], 0);
    const name = args.slice(1).join(' ');
    if (price <= 0 || price > 1e9 || !name || name.length > 50 || shop.length >= 25 || shop.some(i => i.name.toLowerCase() === name.toLowerCase())) {
      return reply(message, 'Erreur', `\`${p}additem prix nom\` (nom unique, 25 articles maximum)`);
    }
    shop.push({ name, price });
    saveDb();
    return reply(message, 'Boutique', `**${name}** ajouté pour ${price} coins.`);
  }
  if (command === 'delitem' || command === 'buy') {
    if (command === 'delitem' && !hasPerm) return no();
    const name = args.join(' ').toLowerCase();
    const item = shop.find(i => i.name.toLowerCase() === name);
    if (!item) return reply(message, 'Erreur', 'Article introuvable.');
    if (command === 'delitem') {
      shop.splice(shop.indexOf(item), 1);
      saveDb();
      return reply(message, 'Boutique', `**${item.name}** retiré.`);
    }
    const buyer = account(gid, me);
    if (buyer.wallet < item.price) return reply(message, 'Erreur', "Tu n'as pas assez de coins.");
    buyer.wallet -= item.price;
    (buyer.items ??= []).push(item.name);
    saveDb();
    return reply(message, 'Achat', `Tu as acheté **${item.name}**.`);
  }
  if (command === 'inventory') {
    const count = {};
    for (const n of account(gid, who.id).items ?? []) count[n] = (count[n] ?? 0) + 1;
    return reply(message, 'Inventaire', `${who}\n${Object.entries(count).map(([n, c]) => `${n} x${c}`).join('\n').slice(0, 3500) || 'Vide.'}`);
  }

  // Coin
  const acc = account(gid, me);
  if (['weekly', 'beg', 'crime', 'rob'].includes(command)) {
    const delay = { weekly: 7 * 86400000, beg: 300000, crime: 7200000, rob: 7200000 }[command];
    const left = (acc[command] ?? 0) + delay - Date.now();
    if (left > 0) return reply(message, 'Patiente', `Reviens ${wait(left)}.`);
    let result;
    if (command === 'rob') {
      if (!target || target.id === me) return reply(message, 'Erreur', 'Mentionne un autre membre.');
      const victim = account(gid, target.id);
      if (victim.wallet < 100) return reply(message, 'Erreur', 'Ce membre a moins de 100 coins sur lui.');
      if (Math.random() < 0.4) {
        const n = rand(1, Math.floor(victim.wallet * 0.3));
        victim.wallet -= n;
        acc.wallet += n;
        result = `Tu voles **${n}** coins à ${target}.`;
      } else {
        const n = Math.min(acc.wallet, 100);
        acc.wallet -= n;
        result = `Raté, tu paies **${n}** coins d'amende.`;
      }
    } else if (command === 'crime' && Math.random() < 0.45) {
      const n = Math.min(acc.wallet, rand(100, 300));
      acc.wallet -= n;
      result = `Tu te fais prendre et perds **${n}** coins.`;
    } else {
      const n = { weekly: 3000, beg: rand(5, 50), crime: rand(200, 600) }[command];
      acc.wallet += n;
      result = `Tu gagnes **${n}** coins.`;
    }
    acc[command] = Date.now();
    saveDb();
    return reply(message, command[0].toUpperCase() + command.slice(1), result);
  }
  if (['slots', 'dice', 'roulette'].includes(command)) {
    const n = amountOf(args[0], acc.wallet);
    if (n <= 0 || n > acc.wallet) return reply(message, 'Erreur', 'Montant invalide.');
    let gain, detail;
    if (command === 'slots') {
      const symbols = ['7', 'BAR', 'A', 'K', 'Q'];
      const r = [0, 1, 2].map(() => symbols[rand(0, 4)]);
      const unique = new Set(r).size;
      gain = unique === 1 ? n * 9 : unique === 2 ? 0 : -n;
      detail = `[ ${r.join(' | ')} ]`;
    } else if (command === 'dice') {
      const a = rand(1, 6), b = rand(1, 6);
      gain = a > b ? n : a < b ? -n : 0;
      detail = `Toi : **${a}**\nBot : **${b}**`;
    } else {
      const choice = args[1]?.toLowerCase();
      if (!['rouge', 'noir', 'vert'].includes(choice)) return reply(message, 'Erreur', `\`${p}roulette montant rouge|noir|vert\``);
      const x = rand(0, 36);
      const color = x === 0 ? 'vert' : x % 2 ? 'rouge' : 'noir';
      gain = color === choice ? n * (color === 'vert' ? 35 : 1) : -n;
      detail = `La bille tombe sur **${x} ${color}**`;
    }
    acc.wallet += gain;
    saveDb();
    const outcome = gain > 0 ? `Tu gagnes **${gain}** coins.` : gain < 0 ? `Tu perds **${-gain}** coins.` : 'Mise rendue.';
    return reply(message, HELP.jeux[0], `${detail}\n${outcome}`);
  }
  if (command === 'balance') {
    const user = target ?? message.author;
    const a = account(gid, user.id);
    return reply(message, 'Solde', `${user}\nPortefeuille : **${a.wallet}**\nBanque : **${a.bank}**`);
  }
  if (command === 'daily' || command === 'work') {
    const delay = command === 'daily' ? 86400000 : 3600000;
    const left = acc[command] + delay - Date.now();
    if (left > 0) return reply(message, 'Patiente', `Reviens ${wait(left)}.`);
    const gain = command === 'daily' ? 500 : rand(50, 200);
    acc.wallet += gain;
    acc[command] = Date.now();
    saveDb();
    return reply(message, command === 'daily' ? 'Daily' : 'Work', `Tu gagnes **${gain}** coins.`);
  }
  if (command === 'pay') {
    const n = amountOf(args[1], acc.wallet);
    if (!target || target.id === me || n <= 0 || n > acc.wallet) return reply(message, 'Erreur', 'Membre ou montant invalide.');
    acc.wallet -= n;
    account(gid, target.id).wallet += n;
    saveDb();
    return reply(message, 'Paiement', `Tu as donné **${n}** coins à ${target}.`);
  }
  if (command === 'dep' || command === 'with') {
    const [from, to] = command === 'dep' ? ['wallet', 'bank'] : ['bank', 'wallet'];
    const n = amountOf(args[0], acc[from]);
    if (n <= 0 || n > acc[from]) return reply(message, 'Erreur', 'Montant invalide.');
    acc[from] -= n;
    acc[to] += n;
    saveDb();
    return reply(message, 'Banque', `Portefeuille : **${acc.wallet}**\nBanque : **${acc.bank}**`);
  }
  if (command === 'coinflip') {
    const n = amountOf(args[0], acc.wallet);
    const choice = args[1]?.toLowerCase();
    if (n <= 0 || n > acc.wallet || !['pile', 'face'].includes(choice)) return reply(message, 'Erreur', `\`${p}coinflip montant pile|face\``);
    const result = Math.random() < 0.5 ? 'pile' : 'face';
    acc.wallet += result === choice ? n : -n;
    saveDb();
    return reply(message, 'Pile ou face', `Résultat : **${result}**\nTu ${result === choice ? 'gagnes' : 'perds'} **${n}** coins.`);
  }
  if (command === 'leaderboard') {
    const top = Object.entries(db.users)
      .filter(([k]) => k.startsWith(`${gid}-`))
      .map(([k, a]) => [k.split('-')[1], a.wallet + a.bank])
      .sort((a, b) => b[1] - a[1]).slice(0, 10);
    return reply(message, 'Classement', top.map(([id, t], i) => `**${i + 1}.** <@${id}> - ${t}`).join('\n') || 'Personne pour le moment.');
  }
}

client.on(Events.MessageCreate, m => run(m).catch(console.error));
client.once(Events.ClientReady, c => console.log(`${c.user.tag} est en ligne`));
client.login(config.token);
