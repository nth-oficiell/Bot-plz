// Économie par serveur : pièces, +daily, +pay, +solde, +riches, et boutique de rôles (+boutique).
const store = require('./store');
const { PermissionFlagsBits, MessageFlags } = require('discord.js');
const { card, V2 } = require('./ui');

const KEY = 'economie';
const DAY = 24 * 3600_000;
const COIN = 'pièces';
const data = gid => store.get(gid, KEY, { users: {}, shop: [] });
const acct = (d, uid) => (d.users[uid] ??= { coins: 0, last: 0, streak: 0 });
const fmt = n => Number(n).toLocaleString('fr-FR');
function box(color, ...parts) {
  return { components: [card(color, parts)], flags: V2, allowedMentions: { parse: [] } };
}
const ok = (...p) => box(0x22c55e, ...p);
const bad = t => ({ ...box(0xef4444, t), flags: V2 | MessageFlags.Ephemeral });

async function daily(i) {
  const d = data(i.guildId), a = acct(d, i.user.id), now = Date.now();
  if (now - a.last < DAY) {
    const left = Math.ceil((a.last + DAY - now) / 60_000);
    return i.reply(bad(`Tu as déjà pris ta récompense. Reviens dans **${Math.floor(left / 60)} h ${left % 60} min**.`));
  }
  a.streak = now - a.last < 2 * DAY ? a.streak + 1 : 1;
  const gain = 100 + Math.min(a.streak - 1, 6) * 25;
  a.coins += gain; a.last = now; store.save();
  return i.reply(ok(`## Récompense du jour`, `Tu gagnes **${fmt(gain)}** pièces.`, `Série : **${a.streak} jour${a.streak > 1 ? 's' : ''}** · Solde : **${fmt(a.coins)}**`));
}

async function solde(i) {
  const u = i.options.getUser('membre') || i.user;
  const a = acct(data(i.guildId), u.id);
  return i.reply(ok(`## Solde de <@${u.id}>`, `**${fmt(a.coins)}** pièces`));
}

async function pay(i) {
  const u = i.options.getUser('membre'), n = i.options.getInteger('montant');
  if (!u || u.bot || u.id === i.user.id) return i.reply(bad('Choisis un autre membre (pas un bot).'));
  if (!Number.isInteger(n) || n < 1) return i.reply(bad('Le montant doit être un nombre entier positif.'));
  const d = data(i.guildId), from = acct(d, i.user.id);
  if (from.coins < n) return i.reply(bad(`Tu n’as que **${fmt(from.coins)}** pièces.`));
  from.coins -= n; acct(d, u.id).coins += n; store.save();
  return i.reply(ok(`## Paiement envoyé`, `<@${i.user.id}> a donné **${fmt(n)}** pièces à <@${u.id}>.`));
}

async function riches(i) {
  const top = Object.entries(data(i.guildId).users).filter(([, a]) => a.coins > 0).sort((a, b) => b[1].coins - a[1].coins).slice(0, 10);
  const medals = [];
  return i.reply(ok(`## Les plus riches`, top.length ? top.map(([id, a], k) => `${medals[k] || `**${k + 1}.**`} <@${id}> — ${fmt(a.coins)}`).join('\n') : 'Personne n’a encore de pièces. Lance `+daily` !'));
}

async function donner(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply(bad('Il faut la permission « Gérer le serveur ».'));
  const u = i.options.getUser('membre'), n = i.options.getInteger('montant');
  if (!u || !Number.isInteger(n) || n === 0) return i.reply(bad('Donne un membre et un montant (négatif pour retirer).'));
  const a = acct(data(i.guildId), u.id);
  a.coins = Math.max(0, a.coins + n); store.save();
  return i.reply(ok(`Solde de <@${u.id}> : **${fmt(a.coins)}** pièces.`));
}

async function boutique(i) {
  const d = data(i.guildId), action = (i.options.getString('action') || 'voir').toLowerCase();
  const role = i.options.getRole?.('role'), prix = i.options.getInteger('prix');
  const admin = i.memberPermissions?.has(PermissionFlagsBits.ManageRoles);
  if (action === 'ajouter' || action === 'retirer') {
    if (!admin) return i.reply(bad('Il faut la permission « Gérer les rôles ».'));
    if (!role) return i.reply(bad('Indique le rôle.'));
    if (action === 'retirer') { d.shop = d.shop.filter(x => x.role !== role.id); store.save(); return i.reply(ok(`<@&${role.id}> n’est plus en vente.`)); }
    if (!Number.isInteger(prix) || prix < 1) return i.reply(bad('Indique un prix positif.'));
    if (role.managed || role.id === i.guildId) return i.reply(bad('Ce rôle ne peut pas être vendu.'));
    if (i.guild.members.me && role.position >= i.guild.members.me.roles.highest.position) return i.reply(bad('Ce rôle est au-dessus du mien : je ne pourrai pas le donner.'));
    if (require('./slash-core').roleAbove(i, role)) return i.reply(bad('Ce rôle est au-dessus ou égal à ton rôle le plus haut.'));
    if (d.shop.length >= 25 && !d.shop.some(x => x.role === role.id)) return i.reply(bad('25 rôles maximum dans la boutique.'));
    d.shop = d.shop.filter(x => x.role !== role.id).concat({ role: role.id, prix }); store.save();
    return i.reply(ok(`<@&${role.id}> est en vente pour **${fmt(prix)}** pièces.`));
  }
  if (action === 'acheter') {
    const item = role && d.shop.find(x => x.role === role.id);
    if (!item) return i.reply(bad('Ce rôle n’est pas dans la boutique. Regarde `+boutique`.'));
    const member = await i.guild.members.fetch(i.user.id);
    if (member.roles.cache.has(item.role)) return i.reply(bad('Tu as déjà ce rôle.'));
    const a = acct(d, i.user.id);
    if (a.coins < item.prix) return i.reply(bad(`Il te faut **${fmt(item.prix)}** pièces, tu en as **${fmt(a.coins)}**.`));
    a.coins -= item.prix; // avant l'attente : deux achats en même temps ne partagent pas le même solde
    try { await member.roles.add(item.role, 'Achat boutique'); } catch { a.coins += item.prix; return i.reply(bad('Je n’arrive pas à donner ce rôle (permissions ?).')); }
    store.save();
    return i.reply(ok(`## Achat réussi`, `Tu as maintenant <@&${item.role}>.`, `Solde : **${fmt(a.coins)}**`));
  }
  const list = d.shop.filter(x => i.guild.roles.cache.has(x.role)).sort((a, b) => a.prix - b.prix);
  return i.reply(ok('## Boutique de rôles', list.length ? list.map(x => `<@&${x.role}> — **${fmt(x.prix)}** ${COIN}`).join('\n') : 'Rien en vente pour l’instant.', '-',
    '-# Acheter : `+boutique acheter @rôle` · Admins : `+boutique ajouter @rôle prix`, `+boutique retirer @rôle`'));
}

module.exports = { daily, solde, pay, riches, donner, boutique };
