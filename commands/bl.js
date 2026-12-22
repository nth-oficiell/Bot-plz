const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const blacklist = require('../utils/blacklist');
const { text, sep, v2e } = require('../utils/ui');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bl')
    .setDescription('Blacklister un utilisateur sur tous les serveurs de tous les bots (owners)')
    .addUserOption(o => o.setName('user').setDescription('Utilisateur à bannir partout').setRequired(true))
    .addStringOption(o => o.setName('raison').setDescription('Raison de la blacklist').setRequired(false).setMaxLength(300)),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    const user = i.options.getUser('user', true);
    if (!user) return i.reply(v2e([text('Utilisateur introuvable.')]));
    if (user.bot) return i.reply(v2e([text('Impossible de blacklister un bot.')]));
    if (config.ownerIds.includes(user.id)) return i.reply(v2e([text('Impossible de blacklister un owner.')]));

    const reason = (i.options.getString('raison') || '').trim().slice(0, 300);
    const was = blacklist.isBlacklisted(user.id);
    blacklist.add(user.id, { by: i.user.id, reason });

    await i.deferReply();
    let r;
    try {
      r = await blacklist.banEverywhere(user.id, { extraClients: [i.client] });
    } catch (e) {
      console.error('[bl]', e);
      r = { bots: 0, guilds: 0, banned: 0, failed: 0, failedNames: [] };
    }

    const lines = [
      `**Utilisateur :** ${user.username ?? 'Utilisateur'} (\`${user.id}\`)`,
      `**Serveurs bannis :** ${r.banned}/${r.guilds}${r.failed ? ` · ${r.failed} échec(s)` : ''}`,
      `**Bots connectés :** ${r.bots}`,
      `**Raison :** ${reason || 'Aucune raison fournie'}`
    ];
    if (!r.guilds) {
      lines.push('', "Aucun serveur accessible pour le moment : l'utilisateur sera banni dès qu'un bot le recevra.");
    } else if (r.failed) {
      lines.push('', `-# Échecs : permission « Bannir des membres » manquante ou rôle du bot trop bas${r.failedNames.length ? ` (${r.failedNames.join(', ')})` : ''}.`);
    }
    lines.push('', was
      ? 'Cet utilisateur était déjà blacklisté : les bans ont été réappliqués.'
      : "Il sera automatiquement banni s'il rejoint un serveur où un bot est présent. Utilise `/unbl` pour retirer la blacklist et les bans.");

    return i.editReply({
      ...v2e([
        text('## Blacklist globale'),
        sep(),
        text(lines.join('\n'))
      ]),
      allowedMentions: { parse: [] }
    });
  }
};
