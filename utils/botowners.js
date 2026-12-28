// Owners en plus de chaque bot (/owner et <préfixe>owner) : même fichier que le bot Gestion, data/owners.json dans la copie du bot.
const fs = require('fs');
const path = require('path');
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

// Même présentation que le reste des bots : un container sans couleur, un titre, un trait, le texte.
const card = (title, body, _color) => ({
  flags: MessageFlags.IsComponentsV2,
  allowedMentions: { parse: [] },
  components: [new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(body))],
});

// Le cœur des deux versions : renvoie le message à afficher.
function run(sub, dir, userId, action, targetId, p) {
  const use = `\`${p}owner list\` · \`${p}owner add @membre\` · \`${p}owner remove @membre\` · \`${p}owner clear\``;
  if (!isOwner(sub, dir, userId)) return card('Owners du bot', `Cette commande est réservée aux owners du bot.\n-# ${use}`, 0xED4245);
  const extra = list(dir);
  if (!action || action === 'list' || action === 'liste') {
    const all = [...new Set([sub.ownerId, ...extra].filter(Boolean).map(String))];
    return card(`Owners du bot (${all.length})`, `${all.map(id => `- <@${id}> (\`${id}\`)${isPrimary(sub, id) ? ', owner principal' : managerOwners().includes(id) ? ', owner du manager' : ''}`).join('\n') || 'Aucun owner.'}\n\n-# ${use}`);
  }
  if (action === 'add' || action === 'ajouter') {
    if (!targetId) return card('Owners du bot', `Membre introuvable.\n-# Utilisation : \`${p}owner add @membre\``, 0xED4245);
    if (isOwner(sub, dir, targetId)) return card('Owners du bot', `<@${targetId}> est déjà owner du bot.`, 0xFEE75C);
    write(dir, [...extra, String(targetId)]);
    return card('Owner ajouté', `<@${targetId}> est maintenant owner du bot : il a accès à toutes les commandes.`, 0x57F287);
  }
  if (action === 'remove' || action === 'retirer' || action === 'del') {
    if (!targetId) return card('Owners du bot', `Membre introuvable.\n-# Utilisation : \`${p}owner remove @membre\``, 0xED4245);
    if (isPrimary(sub, targetId)) return card('Owners du bot', 'Impossible de retirer l’owner principal du bot.', 0xED4245);
    if (managerOwners().includes(String(targetId))) return card('Owners du bot', 'C’est un owner du manager : il reste owner de tous les bots.', 0xED4245);
    if (!extra.includes(String(targetId))) return card('Owners du bot', `<@${targetId}> n’est pas owner du bot.`, 0xFEE75C);
    write(dir, extra.filter(id => id !== String(targetId)));
    return card('Owner retiré', `<@${targetId}> n’est plus owner du bot.`, 0x57F287);
  }
  if (action === 'clear' || action === 'vider') {
    const keep = managerOwners();
    if (!extra.filter(id => !keep.includes(id)).length) return card('Owners du bot', 'Aucun owner ajouté à retirer. L’owner principal reste owner.', 0xFEE75C);
    write(dir, extra.filter(id => keep.includes(id)));
    const n = extra.filter(id => !keep.includes(id)).length;
    return card('Owners retirés', `${n} owner${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''}. L’owner principal et les owners du manager restent owners.`, 0x57F287);
  }
  return card('Owners du bot', `Sous-commande inconnue.\n-# ${use}`, 0xED4245);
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
    const say = (t, title = 'Préfixe', color) => message.channel.send(card(title, t, color)).catch(() => {});
    if (!('prefix' in cfg)) return say('Ce bot n’a pas de préfixe : il marche avec les commandes `/`.', 'Préfixe', 0xFEE75C);
    if (!m[1]) return say(`Le préfixe du bot est \`${cfg.prefix}\`.\n-# Pour le changer : <@${client.user.id}> prefix <nouveau>`);
    if (!isOwner(sub, dir, message.author.id)) return say('Seuls les owners du bot peuvent changer son préfixe.', 'Préfixe', 0xED4245);
    const next = m[1];
    if (next.length > 5 || /[`@#<>]/.test(next)) return say('Le préfixe doit faire 5 caractères au plus, sans espace ni ` @ # < >.', 'Préfixe', 0xED4245);
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `// Fichier genere automatiquement par le bot manager.\nmodule.exports = ${JSON.stringify({ ...cfg, prefix: next }, null, 2)};\n`);
    fs.renameSync(tmp, file);
    delete require.cache[require.resolve(file)];
    return say(`Le nouveau préfixe est \`${next}\`. Exemple : \`${next}help\`.\n-# Un préfixe propre à un serveur, réglé sur le panel, reste prioritaire sur ce serveur.`, 'Préfixe changé', 0x57F287);
  });
}

module.exports = { list, isOwner, prefixOf, ensureManagerOwners, managerOwners, slash, attachPrefix, attachMentionPrefix, run };
