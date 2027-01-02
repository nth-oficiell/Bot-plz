// Owners en plus de chaque bot (/owner et <préfixe>owner) : même fichier que le bot Gestion, data/owners.json dans la copie du bot.
const fs = require('fs');
const path = require('path');
const { fit } = require('./ui');
const { SlashCommandBuilder, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MessageFlags } = require('discord.js');

const fileOf = dir => path.join(dir, 'data', 'owners.json');
function list(dir) {
  try {
    const raw = JSON.parse(fs.readFileSync(fileOf(dir), 'utf8'));
    return [...new Set((Array.isArray(raw) ? raw : raw?.owners || []).map(String).filter(Boolean))];
  } catch { return []; }
}
function write(dir, ids) {
  const f = fileOf(dir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ owners: [...new Set(ids)] }, null, 2));
  fs.renameSync(`${f}.tmp`, f);
}
// Les owners du manager (config.js à la racine) : owners de tous les bots.
const managerOwners = () => { try { return (require('../config').ownerIds || []).map(String); } catch { return []; } };
// Les écrit dans data/owners.json de la copie : chaque bot les lit déjà là (Gestion, Blacklist, Giveaway…).
function ensureManagerOwners(dir) {
  const ids = managerOwners();
  const cur = list(dir);
  if (ids.some(id => !cur.includes(id))) write(dir, [...cur, ...ids]);
}
const isPrimary = (sub, id) => Boolean(sub?.ownerId) && String(id) === String(sub.ownerId);
const isOwner = (sub, dir, id) => isPrimary(sub, id) || managerOwners().includes(String(id)) || list(dir).includes(String(id));

// Un container sans couleur : une phrase pour une réponse courte, un titre et un trait pour la liste.
const card = (body, title) => {
  const c = new ContainerBuilder();
  if (title) c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`)).addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(new TextDisplayBuilder().setContent(body));
  return { flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] }, components: [c] };
};

// Le cœur des deux versions : renvoie le message à afficher.
function run(sub, dir, userId, action, targetId, p) {
  if (!isOwner(sub, dir, userId)) return card('Cette commande est réservée aux owners du bot.');
  const extra = list(dir);
  if (!action || action === 'list' || action === 'liste') {
    const all = [...new Set([sub.ownerId, ...extra].filter(Boolean).map(String))];
    const lines = all.map(id => `<@${id}> \`${id}\`${isPrimary(sub, id) ? ', owner principal' : managerOwners().includes(id) ? ', owner du manager' : ''}`);
    return card(`${fit(lines) || '*Aucun owner.*'}\n-# \`${p}owner add @membre\` pour ajouter, \`remove @membre\` pour retirer, \`clear\` pour vider`, `Owners du bot (${all.length})`);
  }
  if (action === 'add' || action === 'ajouter') {
    if (!targetId) return card(`Membre introuvable. Utilise \`${p}owner add @membre\`.`);
    if (isOwner(sub, dir, targetId)) return card(`<@${targetId}> est déjà owner du bot.`);
    write(dir, [...extra, String(targetId)]);
    return card(`<@${targetId}> est maintenant owner du bot : il a accès à toutes les commandes.`);
  }
  if (action === 'remove' || action === 'retirer' || action === 'del') {
    if (!targetId) return card(`Membre introuvable. Utilise \`${p}owner remove @membre\`.`);
    if (isPrimary(sub, targetId)) return card('Impossible de retirer l’owner principal du bot.');
    if (managerOwners().includes(String(targetId))) return card('C’est un owner du manager : il reste owner de tous les bots.');
    if (!extra.includes(String(targetId))) return card(`<@${targetId}> n’est pas owner du bot.`);
    write(dir, extra.filter(id => id !== String(targetId)));
    return card(`<@${targetId}> n’est plus owner du bot.`);
  }
  if (action === 'clear' || action === 'vider') {
    const keep = managerOwners();
    const n = extra.filter(id => !keep.includes(id)).length;
    if (!n) return card('Aucun owner ajouté à retirer. L’owner principal reste owner.');
    write(dir, extra.filter(id => keep.includes(id)));
    return card(`${n} owner${n > 1 ? 's retirés' : ' retiré'}. L’owner principal et les owners du manager restent owners.`);
  }
  return card(`Commande inconnue. Utilise \`${p}owner list\`, \`add\`, \`remove\` ou \`clear\`.`);
}

// La commande /owner, ajoutée aux bots qui n'en ont pas.
function slash(sub, dir) {
  return {
    data: new SlashCommandBuilder().setName('owner').setDescription('Gérer les owners du bot')
      .addSubcommand(s => s.setName('list').setDescription('Voir les owners du bot'))
      .addSubcommand(s => s.setName('add').setDescription('Ajouter un owner').addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true)))
      .addSubcommand(s => s.setName('remove').setDescription('Retirer un owner').addUserOption(o => o.setName('membre').setDescription('Le membre').setRequired(true)))
      .addSubcommand(s => s.setName('clear').setDescription('Retirer tous les owners ajoutés')),
    // Un bot à préfixe peut tomber sur cette commande avec un message : attachPrefix s'en occupe déjà.
    execute: i => !i?.isChatInputCommand?.() ? undefined : i.reply({ ...run(sub, dir, i.user.id, i.options.getSubcommand(), i.options.getUser('membre')?.id, '/'), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }),
  };
}

// Le préfixe du bot : celui du serveur s'il en a un (Gestion V4), sinon celui de sa config.
function prefixOf(dir, gid) {
  try {
    const f = path.join(dir, 'src/settings.js');
    if (gid && fs.existsSync(f)) { const p = require(f).getPrefix?.(gid); if (p) return String(p); }
  } catch {}
  try { return String(require(path.join(dir, 'config.js')).prefix || ''); } catch { return ''; }
}

// <préfixe>owner, pour les bots qui ont un préfixe dans leur config.
function attachPrefix(client, sub, dir) {
  client.on('messageCreate', async message => {
    if (!message.guild || message.author?.bot) return;
    if (!/owner/i.test(message.content || '')) return;
    const p = prefixOf(dir, message.guild.id);
    if (!p || !message.content.toLowerCase().startsWith(`${p}owner`.toLowerCase())) return;
    const args = message.content.slice(p.length).trim().split(/\s+/);
    if (args.shift().toLowerCase() !== 'owner') return;
    const m = /^<@!?(\d{17,20})>$|^(\d{17,20})$/.exec(args[1] || '');
    await message.channel.send(run(sub, dir, message.author.id, String(args[0] || '').toLowerCase(), m && (m[1] || m[2]), p)).catch(() => {});
  });
}

// « @bot prefix & » : change le préfixe du bot (config.js de la copie), pour les owners du bot.
// Les bots relisent config.js tout seuls. « @bot prefix » seul montre le préfixe actuel.
function attachMentionPrefix(client, sub, dir) {
  client.on('messageCreate', async message => {
    if (!message.guild || message.author?.bot || !client.user || !message.content?.startsWith('<@')) return;
    const m = new RegExp(`^<@!?${client.user.id}>\\s*(?:prefix|préfixe|prefixe)(?:\\s+(\\S+))?\\s*$`, 'i').exec(message.content || '');
    if (!m) return;
    const file = path.join(dir, 'config.js');
    let cfg = {};
    try { delete require.cache[require.resolve(file)]; cfg = require(file) || {}; } catch {}
    const say = t => message.channel.send(card(t)).catch(() => {});
    if (!('prefix' in cfg)) return say('Ce bot n’a pas de préfixe : il marche avec les commandes `/`.');
    if (!m[1]) return say(`Le préfixe du bot est \`${cfg.prefix}\`.\n-# Pour le changer : <@${client.user.id}> prefix <nouveau>`);
    if (!isOwner(sub, dir, message.author.id)) return say('Seuls les owners du bot peuvent changer son préfixe.');
    const next = m[1];
    if (next.length > 5 || /[`@#<>]/.test(next)) return say('Le préfixe doit faire 5 caractères au plus, sans espace ni ` @ # < >.');
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `// Fichier genere automatiquement par le bot manager.\nmodule.exports = ${JSON.stringify({ ...cfg, prefix: next }, null, 2)};\n`);
    fs.renameSync(tmp, file);
    delete require.cache[require.resolve(file)];
    return say(`Le nouveau préfixe est \`${next}\`. Exemple : \`${next}help\`.\n-# Un préfixe propre à un serveur, réglé sur le panel, reste prioritaire sur ce serveur.`);
  });
}

module.exports = { list, isOwner, prefixOf, ensureManagerOwners, managerOwners, slash, attachPrefix, attachMentionPrefix, run };
