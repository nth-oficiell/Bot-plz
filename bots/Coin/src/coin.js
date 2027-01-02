const fs = require('node:fs');
const path = require('node:path');
const { MessageFlags, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, StringSelectMenuBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MediaGalleryBuilder, MediaGalleryItemBuilder } = require('discord.js');
const botconfig = require('./botconfig');
const profile = require('./profile');
const container = require('./container');
const games = require('./rp/games');
const economy = require('./rp/economy');
const teams = require('./rp/teams');
const extras = require('./rp/extras');
const more = require('./rp/more');
const { emojis, icon } = require('./emojis');
const { nf, tranche, numero, liste } = require('./rp/ui');
const { recover, account: rpAccount } = require('./rp/store');
const RP = { ...games, ...economy, ...teams, ...extras, ...more };
delete RP.teamOf;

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
  message.reply({ components: [box(icon(title === 'Erreur' || title === 'Refusé' ? 'error' : 'coin') + title, body)], flags: V2, allowedMentions: { parse: [] } });

// ---------- Help ----------
const HELP = {
  metierplus: ['Métiers avancés', [['arrest @membre', 'Arrêter un membre recherché (policier)'], ['braquage @membre', 'Braquer sa banque (braqueur)'],
    ['hack @membre', 'Voler sa crypto (hacker)'], ['kill @membre', 'Exécuter un contrat (tueur)'], ['cambriolage @membre', 'Cambrioler un membre'],
    ['pegre', 'Ton profil illégal'], ['shopillegal [nom]', 'Marché noir'], ['securite [physique|cyber]', 'Te protéger']]],
  revenus: ['Revenus', [['crypto [buy|sell n]', 'Acheter et vendre'], ['printer [buy nom n|collect]', 'Minage crypto'], ['tycoon [buy nom n|collect]', 'Revenu passif'],
    ['entreprise [create nom|invest n]', 'Ton entreprise'], ['recruter @membre', 'Embaucher'], ['licencier @membre', 'Licencier'], ['salaire', 'Toucher ta paye'],
    ['coffre [1-5]', 'Coffre mystère'], ['bankupgrade', 'Améliorer la banque']]],
  cartes: ['Cartes et ventes', [['carddrop', 'Tirer une carte'], ['mycards [@membre]', 'Ta collection'], ['duel @membre mise', 'Duel de cartes'],
    ['casino', 'Liste des jeux'], ['enchere objet prix', 'Vendre aux enchères'], ['trade @membre objet', 'Donner un objet'], ['giveaway montant [s]', 'Giveaway (permission)']]],
  utilitaire: ['Utilitaire', [['xp [@membre]', 'XP et niveau'], ['info', 'Infos du bot et du serveur'], ['botinfo', 'Statistiques du bot'], ['tutoriel', 'Bien démarrer'],
    ['changelog', 'Nouveautés'], ['roleinfo @role', 'Infos d’un rôle'], ['say message', 'Faire parler le bot (permission)'], ['serverprofile pseudo|reset', 'Surnom du bot (permission)']]],
  admin: ['Admin', [['config', 'Réglages du serveur'], ['setup', 'Réglages du serveur'], ['eco add|remove|set @membre n', 'Gérer des coins'], ['give @membre n', 'Donner des coins'],
    ['reset @membre|all', 'Remettre à zéro'], ['setmanager @role', 'Rôle gérant'], ['logs [ici|off]', 'Salon de logs'], ['limites [rob|hack|braquage n]', 'Limites par jour']]],
  equipes: ['Équipes avancées', [['allteams', 'Toutes les équipes'], ['ttop', 'Classement'], ['tinfos [id|@membre]', 'Fiche'], ['tcreate nom', 'Créer'], ['tdelete', 'Dissoudre'],
    ['tinvite @membre', 'Inviter'], ['tkick @membre', 'Expulser'], ['tleave', 'Quitter'], ['tpromote @membre', 'Promouvoir'], ['tdemote @membre', 'Rétrograder'],
    ['tdep n', 'Déposer'], ['twith n', 'Retirer'], ['tedit nom|desc texte', 'Modifier'], ['tbuy [nom]', 'Boutique d’équipe'], ['ville', 'Ta ville'], ['army', 'Armée'], ['attack id n', 'Attaquer']]],
  illegal: ['Illégal', [['casse', 'Cambrioler une baraque'], ['carjack', 'Voler une voiture'], ['fourgon', 'Attaquer un fourgon (très risqué)'],
    ['arnaque @membre', 'Arnaquer un membre'], ['prison', 'Voir ta peine'], ['caution', 'Sortir de prison (500)']]],
  plus: ['Bonus', [['slut', 'Petit boulot risqué'], ['gift mise', 'Trois cartes, une gagnante'], ['drop montant', 'Lâcher des coins dans le salon'],
    ['livret [dep|with montant]', 'Épargne à 2 % par jour'], ['cooldown', 'Tes attentes en cours'], ['badges [@membre]', 'Tes badges'],
    ['take @membre montant', 'Retirer des coins (permission)'], ['setmoney @membre montant', 'Fixer la poche (permission)'],
    ['setbank @membre montant', 'Fixer la banque (permission)'], ['blacklist [@membre]', 'Bloquer un membre (permission)'], ['unblacklist @membre', 'Débloquer (permission)']]],
  menu: ['Menu help', [['help', "Affiche le menu d'aide du bot"]]],
  owner: ['Owner', [
    ['owner @membre', 'Ajoute un owner (créateur)'], ['unowner @membre', 'Retire un owner (créateur)'],
    ['owners', 'Liste les owners'], ['prefix [nouveau]', 'Change le préfixe du bot (owner)'],
    ['botconfig', 'Ouvre le Profile Builder du bot (owner)'],
    ['container', 'Ouvre le constructeur de container (owner)'],
    ['resetcoins @membre', 'Remet un compte à zéro'],
    ['clearowners', 'Retire tous les owners (créateur)'], ['serverlist', 'Liste les serveurs du bot']]],
  permission: ['Permission', [
    ['setperm @role', 'Autorise un rôle à gérer les coins'], ['delperm @role', 'Retire cette autorisation'],
    ['perms', 'Liste les rôles autorisés'], ['addcoins @membre montant', 'Ajoute des coins (ou addmoney)'],
    ['removecoins @membre montant', 'Retire des coins (ou removemoney)']]],
  coin: ['Coin', [
    ['balance [@membre]', 'Voir le solde'], ['daily', 'Récompense quotidienne (série = plus de coins)'], ['work', 'Travailler (1 fois par heure)'],
    ['pay @membre montant', 'Donner des coins'], ['dep montant|all', 'Déposer en banque'],
    ['with montant|all', 'Retirer de la banque'], ['coinflip montant pile|face', 'Pile ou face'],
    ['leaderboard', 'Classement du serveur'], ['weekly', 'Récompense de la semaine'],
    ['beg', 'Mendier (toutes les 5 minutes)'], ['crime', 'Tenter un coup risqué (toutes les 2 heures)'],
    ['rob @membre', 'Voler un portefeuille (toutes les 2 heures)']]],
  jeux: ['Jeux', [['slots montant', 'Machine à sous'], ['dice montant', 'Ton dé contre celui du bot'],
    ['roulette montant rouge|noir|vert|0-36', 'Roulette'], ['blackjack montant', 'Blackjack (bj)'],
    ['gunfight @membre montant', 'Duel de rapidité (gf)'], ['pfc @membre montant', 'Pierre feuille ciseaux'],
    ['puissance4 @membre montant', 'Puissance 4 (p4)']]],
  boutique: ['Boutique', [['shop', 'Voir la boutique'], ['buy [nom]', 'Acheter un article'], ['batiment', 'Entrepôt et bâtiments (bat)'],
    ['profil [@membre]', 'Profil complet (inv)'], ['inventory [@membre]', 'Voir un inventaire'],
    ['additem prix nom', 'Ajouter un article (permission)'], ['delitem nom', 'Retirer un article (permission)']]],
  metiers: ['Métiers et illégal', [['rep @membre', 'Donner une réputation'], ['job [nom]', 'Choisir un métier'],
    ['mine', 'Miner avec un wagon'], ['wagon', 'Voir et vendre les minerais'], ['mobil', 'Téléphone illégal'],
    ['recolt', 'Récolter (cultivateur)']]],
  teams: ['Teams', [['team [create|add|kick|leave|dep|rep]', 'Gérer ta team'], ['tarmy', "Gérer l'armée"],
    ['tarmysend id troupes', 'Envoyer des renforts (tas)'], ['tspy id', 'Espionner une team'],
    ['tattack id troupes', 'Attaquer une team (tatt)']]],
  public: ['Public', [['avatar [@membre]', 'Photo de profil'], ['userinfo [@membre]', "Informations d'un membre"],
    ['serverinfo', 'Informations du serveur'], ['latence', 'Latence du bot']]]
};

// Si banner.png est dans le dossier du bot, il est utilisé (ne peut pas expirer), sinon le lien
const BANNER_URL = 'https://cdn.discordapp.com/attachments/1586360347101503679/1586510588345979083/95E56E37-6C94-4C13-9E13-CAC773C4F600.png?ex=6b323960&is=6b30e7e0&hm=0e3996f744e4b60ce192b8ef904abb7ef5da04cdf1dfbd00806b5d67553f7328';
const bannerFile = () => path.join(__dirname, '..', 'banner.png');
const bannerFiles = () => (fs.existsSync(bannerFile()) ? [bannerFile()] : []);

// Une commande par ligne, 15 par page.
function helpView(client, key, userId, prefix, page = 0) {
  const p = prefix || (client.config || botconfig.get()).prefix;
  const t = tranche(key ? HELP[key][1].map(([c, d]) => `\`${p}${c}\` ${d}`) : ['Choisis un thème dans le menu.', `**Préfixe :** \`${p}\``], page);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`help:${userId}`)
    .setPlaceholder('Choisis un thème')
    .addOptions(Object.entries(HELP).map(([value, [label]]) => ({ label, value, default: value === key, ...(emojis[value] ? { emoji: { id: emojis[value].id, name: emojis[value].name } } : {}) })));
  const view = box(key ? icon(key) + HELP[key][0] : icon('coin') + 'Aide', t.list.join('\n') + numero(t));
  if (t.n > 1) {
    const bouton = (n, label, off) => new ButtonBuilder().setCustomId(`help:${userId}:${key}:${n}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);
    view.addActionRowComponents(new ActionRowBuilder().addComponents(bouton(t.p - 1, 'Précédent', t.p <= 0), bouton(t.p + 1, 'Suivant', t.p >= t.n - 1)));
  }
  view
    .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL(bannerFiles().length ? 'attachment://banner.png' : BANNER_URL)));
  return view
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(menu));
}

async function handleInteraction(i, client) {
  const id = i.customId || '';
  if (id.startsWith('ow_bcm:')) {
    if (!isBotOwner(i.user.id, client)) return i.reply({ components: [box('Refusé', "Tu n'as pas la permission.")], flags: V2 | MessageFlags.Ephemeral });
    return profile.handleModal(i, client);
  }
  if (id.startsWith('ow_bc:')) {
    if (!isBotOwner(i.user.id, client)) return i.reply({ components: [box('Refusé', "Tu n'as pas la permission.")], flags: V2 | MessageFlags.Ephemeral });
    return profile.handleInteraction(i, client);
  }
  if (id.startsWith('ctn_')) return container.handleInteraction(i);
  if (!id.startsWith('help:')) return;
  const [, owner, cle, n] = id.split(':');
  const cfgPrefix = (client.config || botconfig.get()).prefix;
  const p = client.db?.prefix?.[i.guildId] || cfgPrefix;
  try {
    if (owner !== i.user.id) {
      return await i.reply({ components: [box('Help', `Fais \`${p}help\` pour avoir ton propre menu.`)], flags: V2 | MessageFlags.Ephemeral });
    }
    const key = cle || i.values[0];
    if (!HELP[key]) return;
    await i.update({ components: [helpView(client, key, i.user.id, p, Number(n) || 0)], files: bannerFiles(), attachments: [], flags: V2 });
  } catch (e) { console.error(e); }
}

// ---------- Montants réglables par serveur (site) ----------
const MONEY = {
  daily: 500, streakEvery7: 1000, weekly: 3000, workMin: 50, workMax: 200, workMinutes: 60, begMin: 5, begMax: 50, begMinutes: 5,
  crimeMin: 200, crimeMax: 600, crimeFail: 45, crimeMinutes: 120, robWin: 40, robPercent: 30, robMinutes: 120, robFine: 100, start: 0, maxBet: 0,
  msgMin: 0, msgMax: 0, msgSeconds: 60,
};
const money = (db, gid) => ({ ...MONEY, ...(db.money?.[gid] || {}) });
const between = (a, b) => rand(Math.min(a, b), Math.max(a, b));

// ---------- Commandes ----------
const amountOf = (raw, max) => (raw === 'all' ? max : /^\d+$/.test(raw ?? '') ? Number(raw) : 0);
const wait = ms => `<t:${Math.ceil((Date.now() + ms) / 1000)}:R>`;
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

const known = Object.values(HELP).flatMap(([, list]) => list.map(([c]) => c.split(' ')[0]));
const ALIASES = {
  withdraw: 'with', deposit: 'dep', cd: 'cooldown', bal: 'balance', ping: 'latence', addmoney: 'addcoins', removemoney: 'removecoins', bj: 'blackjack', slot: 'slots', roll: 'roulette',
  gun: 'gunfight', gf: 'gunfight', p4: 'puissance4', power4: 'puissance4', 'pierre-feuille-ciseau': 'pfc',
  profile: 'profil', inv: 'profil', inventaire: 'profil', boutique: 'shop', bat: 'batiment', batiments: 'batiment',
  'métier': 'job', minerais: 'wagon', phone: 'mobil', mobile: 'mobil', blanchir: 'mobil', drugs: 'recolt', rt: 'recolt',
  tarm: 'tarmy', tas: 'tarmysend', tatt: 'tattack'
};

// Les owners de data/owners.json (owners du manager, /owner add).
function fileOwners() { try { const r = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'owners.json'), 'utf8')); return (Array.isArray(r) ? r : r.owners || []).map(String); } catch { return []; } }
function isBotOwner(userId, client) {
  const c = client.config || botconfig.get() || {};
  const me = String(userId);
  const creatorId = String(c.creatorID || c.ownerId || '');
  if (creatorId && me === creatorId) return true;
  if (fileOwners().includes(me)) return true;
  return Array.isArray(client.db?.owners) && client.db.owners.map(String).includes(me);
}

// Accepte une mention (<@id> ou <@!id>) ou un identifiant brut.
function parseUserId(raw) {
  const s = String(raw ?? '');
  const m = s.match(/^<@!?(\d+)>$/);
  if (m) return m[1];
  return /^\d{15,25}$/.test(s) ? s : null;
}

async function findUser(message, client, raw) {
  const id = parseUserId(raw);
  if (!id) return null;
  let u = null;
  try { u = message.mentions?.users?.get?.(id) || client?.users?.cache?.get?.(id) || null; } catch {}
  if (!u && client?.users?.fetch) { try { u = await client.users.fetch(id); } catch {} }
  if (!u && message.mentions?.users?.find) {
    try { u = message.mentions.users.filter(x => !x.bot).find(x => raw.includes(x.id)) || null; } catch {}
  }
  return u && !u.bot ? u : null;
}

// Accepte une mention de rôle (<@&id>) ou un identifiant brut.
function findRole(message, raw) {
  const s = String(raw ?? '');
  const m = s.match(/^<@&(\d+)>$/);
  const id = m ? m[1] : /^\d{15,25}$/.test(s) ? s : null;
  if (id) {
    const role = message.mentions?.roles?.get?.(id) || message.guild?.roles?.cache?.get?.(id) || null;
    if (role) return role;
  }
  return message.mentions?.roles?.first?.() || null;
}

// Coins gagnés en discutant (0 par défaut), un gain par membre et par délai.
const talked = new Map();
function talkReward(message, client, db, gid) {
  const cfg = money(db, gid);
  if (!cfg.msgMax) return;
  const key = `${client.user?.id}:${gid}:${message.author.id}`;
  if ((talked.get(key) || 0) > Date.now()) return;
  if (talked.size > 5000) for (const [k, t] of talked) if (t < Date.now()) talked.delete(k);
  talked.set(key, Date.now() + cfg.msgSeconds * 1000);
  db.users ??= {};
  rpAccount(client, gid, message.author.id).wallet += between(cfg.msgMin, cfg.msgMax);
  client.saveDB?.();
}

async function onMessage(message, client) {
  if (!message.guild || message.author.bot) return;
  const c = client.config || botconfig.get() || {};
  const db = client.db;
  if (!db) return;
  const gid = message.guild.id;
  const cfgPrefix = c.prefix || '=';
  const p = db.prefix?.[gid] || cfgPrefix;
  if (!message.content.startsWith(p)) talkReward(message, client, db, gid);
  if (!message.content.startsWith(p)) return;
  const saveDb = () => client.saveDB?.();
  const cfg = money(db, gid);
  const account = (guild, id) => rpAccount(client, guild, id);

  const args = message.content.slice(p.length).trim().split(/\s+/);
  const rawCommand = args.shift().toLowerCase();
  const command = ALIASES[rawCommand] || rawCommand;
  const me = String(message.author.id);
  const creatorId = String(c.creatorID || c.ownerId || '');
  const isCreator = (!!creatorId && me === creatorId) || fileOwners().includes(me);
  if (!Array.isArray(db.owners)) db.owners = [];
  db.perms ??= {};
  db.users ??= {};
  const isOwner = isCreator || db.owners.map(String).includes(me);
  const rolesPerm = Array.isArray(db.perms[gid]) ? db.perms[gid] : (db.perms[gid] = []);
  const hasPerm = isOwner || (message.member?.roles?.cache?.some?.(r => rolesPerm.includes(r.id)) ?? false) || Boolean(client.commandGranted?.(message, command)); // ou accès donné depuis Gestion
  const no = () => reply(message, 'Refusé', "Tu n'as pas la permission.");

  if (!known.includes(command) && command !== 'help') return;
  if (db.blacklist?.[gid]?.includes(me) && !isOwner) return;
  if (typeof client.commandGate === 'function' && !(await client.commandGate(message, command))) return;
  if (typeof client.supportNotice === 'function') {
    try { await client.supportNotice(message.author, message.channel); } catch {}
  }

  if (command === 'help') {
    return message.reply({ components: [helpView(client, null, me, p)], files: bannerFiles(), flags: V2, allowedMentions: { parse: [] } });
  }

  const target = await findUser(message, client, args[0]);
  const role = findRole(message, args[0]);
  const badTarget = !!args[0] && !target;

  recover(client);
  // Limites par jour réglées par le serveur
  const limit = db.limits?.[gid]?.[command];
  if (limit && target) {
    const a = account(gid, me), day = new Date().toISOString().slice(0, 10);
    if (a.used?.day !== day) a.used = { day };
    if ((a.used[command] ?? 0) >= limit) return reply(message, 'Limite', `Maximum **${limit}** \`${command}\` par jour.`);
    a.used[command] = (a.used[command] ?? 0) + 1;
  }
  const xpAcc = account(gid, me);
  xpAcc.xp = (xpAcc.xp ?? 0) + 1;
  saveDb();
  // Journal des actions d'administration
  const logId = db.logs?.[gid]?.channel;
  if (logId && hasPerm && ['eco', 'give', 'reset', 'take', 'setmoney', 'setbank', 'addcoins', 'removecoins', 'blacklist', 'unblacklist', 'setmanager', 'giveaway'].includes(command)) {
    message.guild.channels.cache.get(logId)?.send?.({ components: [box('Commande utilisée', `<@${me}> : \`${command} ${args.join(' ').replace(/`/g, '').slice(0, 1800)}\``)], flags: V2, allowedMentions: { parse: [] } })?.catch(() => {});
  }
  const BET = { slots: 0, roulette: 0, blackjack: 0, dice: 0, coinflip: 0, gunfight: 1, pfc: 1, puissance4: 1, gift: 0, duel: 1 };
  if (cfg.maxBet && command in BET) {
    const raw = args[BET[command]];
    if (amountOf(raw, account(gid, me).wallet) > cfg.maxBet) return reply(message, 'Mise trop haute', `La mise maximum est de **${nf(cfg.maxBet)}** coins sur ce serveur.`);
  }
  if (Object.hasOwn(RP, command)) return RP[command]({ message, client, gid, me, p, args, target, command, hasPerm, isOwner });

  // Owner
  if (command === 'prefix') {
    if (!isOwner) return no();
    const raw = args[0];
    if (!raw) return reply(message, 'Préfixe', `Préfixe actuel : \`${p}\``);
    if (raw.toLowerCase() === 'reset') {
      if (db.prefix) delete db.prefix[gid];
      saveDb();
      return reply(message, 'Préfixe', `Préfixe remis à \`${cfgPrefix}\`.`);
    }
    if (raw.length > 3 || /\s/.test(raw)) return reply(message, 'Erreur', 'Préfixe invalide (1 à 3 caractères, sans espace).');
    (db.prefix ??= {})[gid] = raw;
    saveDb();
    return reply(message, 'Préfixe', `Préfixe changé : \`${raw}\`. Exemple : \`${raw}help\``);
  }
  if (command === 'botconfig') {
    if (!isOwner) return no();
    return profile.open(message, client);
  }
  if (command === 'container') {
    if (!isOwner) return no();
    return container.open(message);
  }
  if (command === 'owner' || command === 'unowner') {
    if (!isCreator) return no();
    if (!target) return reply(message, 'Erreur', 'Mentionne un membre.');
    db.owners = db.owners.filter(id => String(id) !== String(target.id));
    if (command === 'owner') db.owners.push(target.id);
    saveDb();
    return reply(message, 'Owners', `${target} ${command === 'owner' ? 'est maintenant owner.' : "n'est plus owner."}`);
  }
  if (command === 'owners') {
    if (!isOwner) return no();
    return liste(message, 'Owners', db.owners.map(id => `<@${id}>`), 'Aucun owner.');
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
    db.perms[gid] = rolesPerm.filter(id => String(id) !== String(role.id));
    if (command === 'setperm' && !db.perms[gid].includes(role.id)) db.perms[gid].push(role.id);
    saveDb();
    return reply(message, 'Permissions', `${role} ${command === 'setperm' ? 'peut gérer les coins.' : 'ne peut plus gérer les coins.'}`);
  }
  if (command === 'perms') {
    if (!hasPerm) return no();
    return liste(message, 'Permissions', rolesPerm.map(id => `<@&${id}>`), 'Aucun rôle autorisé.');
  }
  if (command === 'addcoins' || command === 'removecoins') {
    if (!hasPerm) return no();
    const rawN = amountOf(args[1], 0);
    if (!target || rawN <= 0) return reply(message, 'Erreur', `\`${p}${command} @membre montant\``);
    const MAX = Number.MAX_SAFE_INTEGER;
    const n = Math.min(rawN, MAX);
    const acc = account(gid, target.id);
    acc.wallet = command === 'addcoins' ? Math.min(MAX, acc.wallet + n) : Math.max(0, acc.wallet - n);
    saveDb();
    const note = rawN > MAX ? `\nMontant limité à **${nf(MAX)}** coins.` : '';
    return reply(message, 'Coins', `Portefeuille de ${target} : **${nf(acc.wallet)}** coins.${note}`);
  }

  if (command === 'clearowners') {
    if (!isCreator) return no();
    db.owners = [];
    saveDb();
    return reply(message, 'Owners', 'Tous les owners ont été retirés.');
  }
  if (command === 'serverlist') {
    if (!isOwner) return no();
    return liste(message, 'Serveurs', client.guilds.cache.map(g => `**${g.name}** — ${nf(g.memberCount)} membres`), 'Aucun serveur.');
  }

  // Public
  const who = target ?? message.author;
  if (command === 'latence') return reply(message, 'Latence', `**${Math.max(0, Math.round(client.ws.ping))} ms**`);
  if (command === 'avatar') {
    if (badTarget) return reply(message, 'Erreur', 'Utilisateur introuvable.');
    const url = who.displayAvatarURL({ size: 1024 });
    const view = box(`Avatar de ${who.username ?? who}`, `${who}`).addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url)));
    return message.reply({ components: [view], flags: V2, allowedMentions: { parse: [] } });
  }
  if (command === 'userinfo') {
    if (badTarget) return reply(message, 'Erreur', 'Utilisateur introuvable.');
    const member = await message.guild.members.fetch(who.id).catch(() => null);
    const joined = member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:D>` : 'Inconnu';
    const created = who.createdTimestamp ? `<t:${Math.floor(who.createdTimestamp / 1000)}:D>` : 'Inconnu';
    return reply(message, 'Informations', `${who}\nID : ${who.id}\nCompte créé : ${created}\nArrivé : ${joined}`);
  }
  if (command === 'serverinfo') {
    const g = message.guild;
    return reply(message, 'Serveur', `${g.name}\nMembres : **${g.memberCount}**\nBoosts : **${g.premiumSubscriptionCount ?? 0}**\nCréé : <t:${Math.floor(g.createdTimestamp / 1000)}:D>`);
  }

  // Boutique
  const shop = ((db.shop ??= {})[gid] ??= []);
  if (command === 'additem') {
    if (!hasPerm) return no();
    const price = amountOf(args[0], 0);
    const name = args.slice(1).join(' ');
    if (price <= 0 || price > 1e9 || !name || name.length > 50 || shop.length >= 25 || shop.some(i => i.name.toLowerCase() === name.toLowerCase())) {
      return reply(message, 'Erreur', `\`${p}additem prix nom\` (nom unique, 25 articles maximum)`);
    }
    shop.push({ name, price });
    saveDb();
    return reply(message, 'Boutique', `**${name}** ajouté pour ${nf(price)} coins.`);
  }
  if (command === 'delitem') {
    if (!hasPerm) return no();
    const name = args.join(' ').toLowerCase();
    const item = shop.find(i => i.name.toLowerCase() === name);
    if (!item) return reply(message, 'Erreur', 'Article introuvable.');
    shop.splice(shop.indexOf(item), 1);
    saveDb();
    return reply(message, 'Boutique', `**${item.name}** retiré.`);
  }
  if (command === 'inventory') {
    if (badTarget) return reply(message, 'Erreur', 'Utilisateur introuvable.');
    const count = {};
    for (const n of account(gid, who.id).items ?? []) count[n] = (count[n] ?? 0) + 1;
    return liste(message, 'Inventaire', Object.entries(count).map(([n, c]) => `${n} x${c}`), '*vide*', `${who}`);
  }

  // Coin
  const acc = account(gid, me);
  if (['weekly', 'beg', 'crime', 'rob'].includes(command)) {
    const delay = { weekly: 7 * 86400000, beg: cfg.begMinutes * 60000, crime: cfg.crimeMinutes * 60000, rob: cfg.robMinutes * 60000 }[command];
    const left = (acc[command] ?? 0) + delay - Date.now();
    if (left > 0) return reply(message, 'Patiente', `Reviens ${wait(left)}.`);
    let result;
    if (command === 'rob') {
      if (!target || target.id === me) return reply(message, 'Erreur', 'Mentionne un autre membre.');
      const victim = account(gid, target.id);
      if (victim.antirob > Date.now()) return reply(message, 'Erreur', 'Ce membre est protégé par un anti-rob.');
      if (victim.wallet < 100) return reply(message, 'Erreur', 'Ce membre a moins de 100 coins sur lui.');
      if (Math.random() < cfg.robWin / 100) {
        const n = rand(1, Math.max(1, Math.floor(victim.wallet * cfg.robPercent / 100)));
        victim.wallet -= n;
        acc.wallet += n;
        result = `Tu voles **${nf(n)}** coins à ${target}.`;
      } else {
        const n = Math.min(acc.wallet, cfg.robFine);
        acc.wallet -= n;
        result = `Raté, tu paies **${nf(n)}** coins d'amende.`;
      }
    } else if (command === 'crime' && Math.random() < cfg.crimeFail / 100) {
      const n = Math.min(acc.wallet, rand(100, 300));
      acc.wallet -= n;
      result = `Tu te fais prendre et perds **${nf(n)}** coins.`;
    } else {
      const n = { weekly: cfg.weekly, beg: between(cfg.begMin, cfg.begMax), crime: between(cfg.crimeMin, cfg.crimeMax) }[command];
      acc.wallet += n;
      result = `Tu gagnes **${nf(n)}** coins.`;
    }
    acc[command] = Date.now();
    saveDb();
    return reply(message, command[0].toUpperCase() + command.slice(1), result);
  }
  if (command === 'dice') {
    const n = amountOf(args[0], acc.wallet);
    if (n <= 0) return reply(message, 'Erreur', `\`${p}${command} montant\``);
    if (n > acc.wallet) return reply(message, 'Erreur', `Tu n'as pas assez de coins dans ton portefeuille (**${nf(acc.wallet)}**).`);
    const a = rand(1, 6), b = rand(1, 6);
    const gain = a > b ? n : a < b ? -n : 0;
    const detail = `Toi : **${a}**\nBot : **${b}**`;
    acc.wallet += gain;
    saveDb();
    const outcome = gain > 0 ? `Tu gagnes **${nf(gain)}** coins.` : gain < 0 ? `Tu perds **${nf(-gain)}** coins.` : 'Mise rendue.';
    return reply(message, 'Dés', `${detail}\n${outcome}`);
  }
  if (command === 'balance') {
    if (badTarget) return reply(message, 'Erreur', 'Utilisateur introuvable.');
    const user = who;
    const a = account(gid, user.id);
    return reply(message, 'Solde', `${user}\n**Portefeuille :** ${nf(a.wallet)} coins\n**Banque :** ${nf(a.bank)} coins`);
  }
  if (command === 'daily' || command === 'work') {
    const delay = command === 'daily' ? 86400000 : cfg.workMinutes * 60000;
    const left = (acc[command] ?? 0) + delay - Date.now();
    if (left > 0) return reply(message, 'Patiente', `Reviens ${wait(left)}.`);
    const bonus = rpAccount(client, gid, me).metier === (command === 'daily' ? 'banquier' : 'ouvrier') ? 1.5 : 1;
    if (command === 'daily') {
      // Serie : un daily dans les 48 h apres le precedent la prolonge, sinon elle repart a 1.
      // +10 % par jour de serie (plafond +90 % au jour 10), et 1000 coins bonus tous les 7 jours.
      const kept = acc.daily && Date.now() - acc.daily < 2 * 86400000;
      const lost = acc.daily && !kept && (acc.streak || 0) > 1 ? acc.streak : 0;
      acc.streak = kept ? (acc.streak || 1) + 1 : 1;
      acc.bestStreak = Math.max(acc.bestStreak || 0, acc.streak);
      const base = Math.floor(cfg.daily * (1 + 0.1 * (Math.min(acc.streak, 10) - 1)) * bonus);
      const milestone = acc.streak % 7 === 0 ? cfg.streakEvery7 : 0;
      acc.wallet += base + milestone;
      acc.daily = Date.now();
      saveDb();
      const next = 7 - (acc.streak % 7);
      const lines = [
        `Tu gagnes **${nf(base + milestone)}** coins.`,
        `Série : **${acc.streak} jour${acc.streak > 1 ? 's' : ''}** (record : ${acc.bestStreak})`,
        milestone ? `Bonus de série : **+${nf(milestone)}** coins.` : `Bonus de **${nf(cfg.streakEvery7)}** coins dans ${next} jour${next > 1 ? 's' : ''}.`,
        lost ? `-# Ta série de ${lost} jours s'est arrêtée : il faut revenir dans les 48 h.` : `-# Reviens entre 24 h et 48 h pour garder ta série.`,
      ];
      return reply(message, 'Daily', lines.join('\n'));
    }
    const gain = Math.floor(between(cfg.workMin, cfg.workMax) * bonus);
    acc.wallet += gain;
    acc[command] = Date.now();
    saveDb();
    return reply(message, 'Work', `Tu gagnes **${nf(gain)}** coins.`);
  }
  if (command === 'pay') {
    const n = amountOf(args[1], acc.wallet);
    if (!target || target.id === me || n <= 0) return reply(message, 'Erreur', `\`${p}pay @membre montant\``);
    if (n > acc.wallet) return reply(message, 'Erreur', `Tu n'as pas assez de coins dans ton portefeuille (**${nf(acc.wallet)}**).`);
    acc.wallet -= n;
    account(gid, target.id).wallet += n;
    saveDb();
    return reply(message, 'Paiement', `Tu as donné **${nf(n)}** coins à ${target}.`);
  }
  if (command === 'dep' || command === 'with') {
    const [from, to] = command === 'dep' ? ['wallet', 'bank'] : ['bank', 'wallet'];
    const n = amountOf(args[0], acc[from]);
    if (n <= 0) return reply(message, 'Erreur', `\`${p}${command} montant|all\``);
    if (n > acc[from]) return reply(message, 'Erreur', command === 'dep' ? `Tu n'as pas assez de coins dans ton portefeuille (**${nf(acc.wallet)}**).` : `Tu n'as pas assez de coins en banque (**${nf(acc.bank)}**).`);
    acc[from] -= n;
    acc[to] += n;
    saveDb();
    return reply(message, 'Banque', `**Portefeuille :** ${nf(acc.wallet)} coins\n**Banque :** ${nf(acc.bank)} coins`);
  }
  if (command === 'coinflip') {
    const n = amountOf(args[0], acc.wallet);
    const choice = args[1]?.toLowerCase();
    if (n <= 0 || !['pile', 'face'].includes(choice)) return reply(message, 'Erreur', `\`${p}coinflip montant pile|face\``);
    if (n > acc.wallet) return reply(message, 'Erreur', `Tu n'as pas assez de coins dans ton portefeuille (**${nf(acc.wallet)}**).`);
    const result = Math.random() < 0.5 ? 'pile' : 'face';
    acc.wallet += result === choice ? n : -n;
    saveDb();
    return reply(message, 'Pile ou face', `Résultat : **${result}**\nTu ${result === choice ? 'gagnes' : 'perds'} **${nf(n)}** coins.`);
  }
  if (command === 'leaderboard') {
    const top = Object.entries(db.users)
      .filter(([k, a]) => k.startsWith(`${gid}-`) && a && typeof a === 'object')
      .map(([k, a]) => [k.split('-')[1], (Number(a.wallet) || 0) + (Number(a.bank) || 0)])
      .sort((a, b) => b[1] - a[1]);
    const place = top.findIndex(([id]) => id === me) + 1;
    return reply(message, 'Classement', [place && `**Ta place :** ${place} sur ${top.length}`, ...top.slice(0, 10).map(([id, t], i) => `**${i + 1}.** <@${id}> — ${nf(t)} coins`)].filter(Boolean).join('\n') || 'Personne pour le moment.');
  }
}

module.exports = { onMessage, handleInteraction, COMMANDS: known, MONEY, money };
