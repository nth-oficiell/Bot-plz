const owners = require('./owners');
const botconfig = require('./botconfig');

const { card, V2 } = require('./ui');
const NO_MENTIONS = { parse: [] };

function reply(message, content) {
  return message.channel.send({ components: [card(null, [content])], flags: V2, allowedMentions: NO_MENTIONS }).catch((e) => console.error('[+owner]', e));
}

async function resolveUser(message, token) {
  if (!token) return null;
  const m = String(token).match(/^<@!?(\d{17,20})>$/);
  const id = m ? m[1] : (/^\d{17,20}$/.test(token) ? token : null);
  if (!id) return null;
  const user = message.client.users.cache?.get(id) || await message.client.users.fetch(id).catch(() => null);
  return user ? { id: user.id } : null;
}

function usage(prefix) {
  return [
    `**Commandes owner** (préfixe \`${prefix}\`)`,
    `- \`${prefix}owner\` ou \`${prefix}owner list\` : liste les owners du bot`,
    `- \`${prefix}owner add @membre\` : ajoute un owner (accès total)`,
    `- \`${prefix}owner remove @membre\` : retire un owner ajouté`,
    `- \`${prefix}owner clear\` : retire tous les owners ajoutés`
  ].join('\n');
}

async function handle(message, args) {
  const prefix = botconfig.get().prefix || '+';
  if (!owners.isOwner(message.author.id)) {
    return reply(message, `Cette commande est réservée aux owners du bot.\n\n${usage(prefix)}`);
  }
  const sub = String(args[0] || '').toLowerCase();

  if (!sub || sub === 'list' || sub === 'liste') {
    const primary = owners.primary();
    const all = owners.list();
    const lines = all.map((id) => `- <@${id}> (\`${id}\`)${id === primary ? ' — owner principal' : ''}`);
    return reply(message, [
      `**Owners du bot (${all.length})**`,
      lines.join('\n') || '*Aucun owner.*',
      '',
      `-# \`${prefix}owner add @membre\` · \`${prefix}owner remove @membre\` · \`${prefix}owner clear\``
    ].join('\n'));
  }

  if (sub === 'add' || sub === 'ajouter') {
    const target = await resolveUser(message, args[1]);
    if (!target) return reply(message, `Membre introuvable.\nUtilisation : \`${prefix}owner add @membre\``);
    if (owners.isOwner(target.id)) return reply(message, `<@${target.id}> est déjà owner du bot.`);
    owners.add(target.id);
    return reply(message, `<@${target.id}> est maintenant owner du bot : il a accès à toutes les commandes.`);
  }

  if (sub === 'remove' || sub === 'retirer' || sub === 'del' || sub === 'delete') {
    const target = await resolveUser(message, args[1]);
    if (!target) return reply(message, `Membre introuvable.\nUtilisation : \`${prefix}owner remove @membre\``);
    if (owners.isPrimary(target.id)) return reply(message, "Impossible de retirer l'owner principal du bot.");
    if (!owners.isOwner(target.id)) return reply(message, `<@${target.id}> n'est pas owner du bot.`);
    owners.remove(target.id);
    return reply(message, `<@${target.id}> n'est plus owner du bot.`);
  }

  if (sub === 'clear' || sub === 'reset' || sub === 'vider') {
    const n = owners.clear();
    if (!n) return reply(message, "Aucun owner ajouté à retirer. L'owner principal reste owner.");
    return reply(message, `${n} owner${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''}. L'owner principal reste owner.`);
  }

  if (sub === 'help' || sub === 'aide') return reply(message, usage(prefix));
  return reply(message, `Sous-commande inconnue.\n\n${usage(prefix)}`);
}

module.exports = { handle, usage };
