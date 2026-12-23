const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const config = require('../config');
const blacklist = require('../utils/blacklist');
const { text, sep, v2e } = require('../utils/ui');

// Liens d'invitation deja crees, par serveur (evite d'en creer un nouveau a chaque commande).
const inviteCache = new Map();
const PAGE_CHARS = 3500;

async function inviteLink(entry) {
  const cached = inviteCache.get(entry.id);
  if (cached) return cached;

  // 1. URL personnalisee du serveur (vanity).
  for (const guild of entry.copies) {
    if (guild.vanityURLCode) {
      const url = `https://discord.gg/${guild.vanityURLCode}`;
      inviteCache.set(entry.id, url);
      return url;
    }
  }

  // 2. Invitation deja existante, sans expiration ni limite d'utilisation.
  for (const guild of entry.copies) {
    const invites = await guild.invites?.fetch?.().catch(() => null);
    const reusable = invites?.find?.(inv => inv?.url && inv.maxAge === 0 && (inv.maxUses === 0 || inv.maxUses == null));
    if (reusable) {
      inviteCache.set(entry.id, reusable.url);
      return reusable.url;
    }
  }

  // 3. Creation d'une invitation permanente avec un bot qui a la permission.
  for (const guild of entry.copies) {
    const me = guild.members?.me;
    if (!me) continue;
    const canInvite = ch => !!ch && typeof ch === 'object' && ch.isTextBased?.()
      && ch.permissionsFor?.(me)?.has?.(PermissionFlagsBits.CreateInstantInvite);
    const channels = [...(guild.channels?.cache?.values?.() || [])];
    const channel = (canInvite(guild.systemChannel) && guild.systemChannel) || channels.find(canInvite);
    if (!channel) continue;
    const inv = await guild.invites?.create?.(channel.id, { maxAge: 0, maxUses: 0, unique: false, reason: 'Commande /server' }).catch(() => null);
    if (inv?.url) {
      inviteCache.set(entry.id, inv.url);
      return inv.url;
    }
  }
  return null;
}

function splitPages(lines) {
  const pages = [];
  let cur = '';
  let count = 0;
  for (const line of lines) {
    if (cur && cur.length + line.length + 2 > PAGE_CHARS) {
      pages.push({ content: cur, count });
      cur = '';
      count = 0;
    }
    cur += (cur ? '\n\n' : '') + line;
    count++;
  }
  if (cur) pages.push({ content: cur, count });
  return pages;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('server')
    .setDescription('Afficher tous les serveurs des bots, triés par membres, avec leurs liens d\'invitation (owners)'),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    await i.deferReply();

    // Meme registre que /bl et /unbl : manager, bots clients et bots perso des managers revendeurs.
    const { botCount, personalBots, items } = blacklist.guildGroups({ extraClients: [i.client] });
    if (!items.length) {
      return i.editReply(v2e([text('## Serveurs'), sep(), text('Aucun serveur trouvé : aucun bot connecté ou aucun serveur.')]));
    }

    const list = items.map(entry => ({
      ...entry,
      members: entry.copies.reduce((max, g) => Math.max(max, Number(g.memberCount) || 0), 0),
      bots: entry.copies.length
    }));
    list.sort((a, b) => b.members - a.members || String(a.name).localeCompare(String(b.name), 'fr'));

    // Récupération des liens d'invitation en parallèle (6 serveurs à la fois).
    let next = 0;
    const worker = async () => {
      while (true) {
        const idx = next++;
        if (idx >= list.length) return;
        list[idx].invite = await inviteLink(list[idx]).catch(() => null);
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, list.length) }, worker));

    const totalMembers = list.reduce((n, s) => n + s.members, 0);
    const lines = list.map((s, n) => {
      const bots = s.bots > 1 ? ` · ${s.bots} bots` : '';
      const invite = s.invite ? `<${s.invite}>` : '-# Invitation indisponible (permission « Gérer le serveur » manquante)';
      return `**${n + 1}.** ${s.name} — \`${s.members.toLocaleString('fr-FR')}\` membre(s)${bots}\n${invite}`;
    });
    const pages = splitPages(lines);
    const perso = personalBots ? ` (dont ${personalBots} bot${personalBots > 1 ? 's' : ''} perso${personalBots > 1 ? 's' : ''})` : '';
    const summary = `**Serveurs :** ${list.length} · **Membres cumulés :** \`${totalMembers.toLocaleString('fr-FR')}\` · **Bots connectés :** ${botCount}${perso}`;

    // Tous les serveurs sont affiches : la liste complete est decoupee en plusieurs messages.
    await i.editReply(v2e([text('## Serveurs'), sep(), text(summary), sep(), text(pages[0].content)]));
    for (let n = 1; n < pages.length; n++) {
      await i.followUp(v2e([text('## Serveurs (suite)'), sep(), text(pages[n].content)])).catch(() => {});
    }
  }
};
