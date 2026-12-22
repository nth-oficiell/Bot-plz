const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const blacklist = require('../utils/blacklist');
const { text, sep, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('unbl')
    .setDescription('Retirer un utilisateur de la blacklist globale et le débannir partout (owners)')
    .addUserOption(o => o.setName('user').setDescription('Utilisateur à retirer de la blacklist et débannir').setRequired(true)),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const user = i.options.getUser('user', true);
    if (!user) return i.reply(v2e([text('Utilisateur introuvable.')]));

    const was = blacklist.remove(user.id);

    await i.deferReply();
    let r;
    try {
      r = await blacklist.unbanEverywhere(user.id, { extraClients: [i.client] });
    } catch (e) {
      console.error('[unbl]', e);
      r = { bots: 0, guilds: 0, unbanned: 0, absent: 0, failed: 0, failedNames: [] };
    }

    const count = [`**Serveurs débannis :** ${r.unbanned}/${r.guilds}`];
    if (r.absent) count.push(`${r.absent} déjà sans ban`);
    if (r.failed) count.push(`${r.failed} échec(s)`);

    const lines = [
      `**Utilisateur :** ${user.username ?? 'Utilisateur'} (\`${user.id}\`)`,
      count.join(' · '),
      `**Bots connectés :** ${r.bots}`
    ];
    if (!r.guilds) {
      lines.push('', "Aucun serveur accessible pour le moment : aucun ban n'a pu être levé.");
    } else if (r.failed) {
      lines.push('', `-# Échecs : permission « Bannir des membres » manquante ou rôle du bot trop bas${r.failedNames.length ? ` (${r.failedNames.join(', ')})` : ''}.`);
    }
    lines.push('', was
      ? "Il n'est plus blacklisté : il ne sera plus re-banni à la reconnexion."
      : "Cet utilisateur n'était pas blacklisté : les bans existants ont été levés.");

    return i.editReply({
      ...v2e([
        text(was ? '## Blacklist retirée' : '## Unban global'),
        sep(),
        text(lines.join('\n'))
      ]),
      allowedMentions: { parse: [] }
    });
  }
};
