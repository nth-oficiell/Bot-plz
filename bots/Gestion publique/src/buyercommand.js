const buyers = require('./buyers');
const owners = require('./owners');
const botconfig = require('./botconfig');

const { card, V2 } = require('./ui');
const NO_MENTIONS = { parse: [] };
const mention = (id) => `<@${id}> (\`${id}\`)`;

function reply(message, content) {
  return message.channel.send({ components: [card(null, [content])], flags: V2, allowedMentions: NO_MENTIONS }).catch((e) => console.error('[+buyer]', e));
}

function parseId(token) {
  if (!token) return null;
  const m = String(token).match(/^<@!?(\d{17,20})>$/);
  if (m) return m[1];
  return /^\d{17,20}$/.test(token) ? token : null;
}

async function resolveUser(message, token) {
  const id = parseId(token);
  if (!id) return null;
  const cached = message.client.users.cache?.get(id);
  if (cached) return cached;
  return message.client.users.fetch(id).catch(() => null);
}

async function handle(message, cmd, args) {
  const prefix = botconfig.get().prefix || '+';
  const author = message.author.id;
  const isOwner = owners.isOwner(author);
  const privileged = isOwner || buyers.isBuyer(author);

  if (cmd === 'buyer' || cmd === 'buyers') {
    if (!privileged) return reply(message, "Cette commande est réservée aux owners et aux buyers du bot.");
    const list = buyers.list();
    if (!list.length) {
      return reply(message, `**Buyers du bot**\nAucun buyer enregistré.\n\n\`${prefix}buyeradd <@membre> [note]\` pour en ajouter un.`);
    }
    const lines = list.map((b, n) =>
      `**${n + 1}.** ${mention(b.id)}${b.tag ? ` · ${b.tag}` : ''}${b.note ? ` — ${b.note}` : ''}${b.at ? ` · <t:${Math.floor(b.at / 1000)}:R>` : ''}`);
    return reply(message, `**Buyers du bot (${list.length})**\n${lines.join('\n').slice(0, 3800)}`);
  }

  if (cmd === 'buyerinfo') {
    if (!privileged) return reply(message, "Cette commande est réservée aux owners et aux buyers du bot.");
    const id = parseId(args[0]);
    if (!id) return reply(message, `Utilisation : \`${prefix}buyerinfo <@membre|id>\``);
    const entry = buyers.get(id);
    const user = await resolveUser(message, args[0]).catch(() => null);
    const tag = user?.tag || user?.username || entry?.tag || 'inconnu';
    if (!entry) {
      return reply(message, `**Informations buyer**\n**Utilisateur :** ${tag} ${mention(id)}\n**Statut :** pas buyer.`);
    }
    return reply(message, [
      '**Informations buyer**',
      `**Utilisateur :** ${tag} ${mention(id)}`,
      `**Ajouté le :** ${entry.at ? `<t:${Math.floor(entry.at / 1000)}:D>` : 'inconnu'}`,
      `**Ajouté par :** ${entry.by ? `<@${entry.by}>` : 'inconnu'}`,
      `**Note :** ${entry.note || '*Aucune*'}`
    ].join('\n'));
  }

  if (!isOwner) return reply(message, "Cette commande est réservée aux owners du bot.");

  if (cmd === 'buyeradd') {
    const user = await resolveUser(message, args[0]);
    if (!user) return reply(message, `Membre introuvable.\nUtilisation : \`${prefix}buyeradd <@membre|id> [note]\``);
    const note = args.slice(1).join(' ').slice(0, 200);
    const { added, entry } = buyers.upsert({ id: user.id, tag: user.tag || user.username || '', note, by: author });
    if (!added) {
      return reply(message, `${mention(user.id)} est déjà buyer.${entry?.note ? `\n**Note :** ${entry.note}` : ''}`);
    }
    return reply(message, `${mention(user.id)} est maintenant buyer du bot : il a accès aux commandes comme un owner.${entry?.note ? `\n**Note :** ${entry.note}` : ''}`);
  }

  if (cmd === 'buyerremove') {
    const id = parseId(args[0]);
    if (!id) return reply(message, `Utilisation : \`${prefix}buyerremove <@membre|id>\``);
    if (!buyers.remove(id)) return reply(message, `${mention(id)} n'est pas buyer du bot.`);
    return reply(message, `${mention(id)} n'est plus buyer du bot.`);
  }

  if (cmd === 'buyerclear') {
    const count = buyers.list().length;
    if (!count) return reply(message, 'Aucun buyer à supprimer.');
    if (String(args[0] || '').toLowerCase() !== 'confirmer') {
      return reply(message, `Cette action supprime ${count} buyer(s). Utilise \`${prefix}buyerclear confirmer\`.`);
    }
    buyers.clear();
    return reply(message, `${count} buyer(s) retiré(s).`);
  }

  return reply(message, `Commandes buyer : \`${prefix}buyer\` · \`${prefix}buyeradd <@membre> [note]\` · \`${prefix}buyerremove <@membre>\` · \`${prefix}buyerinfo <@membre>\` · \`${prefix}buyerclear confirmer\``);
}

module.exports = { handle };
