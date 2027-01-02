const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, v2e } = require('../utils/ui');
const blacklist = require('../utils/blacklist');

const n = v => Number(v || 0).toLocaleString('fr-FR');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stats-bot')
    .setDescription('Nombre de serveurs et de membres touchés par tous les bots (y compris les bots perso)'),

  execute: async i => {
    // Même registre que /server et /bl : manager, bots clients et bots perso des managers revendeurs.
    const { botCount, personalBots, items } = blacklist.guildGroups();
    // Un serveur où plusieurs bots sont présents ne compte qu'une fois.
    const servers = items.map(e => ({ name: e.name, members: e.copies.reduce((m, g) => Math.max(m, Number(g.memberCount) || 0), 0), bots: e.copies.length }));
    const members = servers.reduce((t, s) => t + s.members, 0);
    const copies = servers.reduce((t, s) => t + s.bots, 0);
    const owner = config.ownerIds.includes(i.user.id);
    const top = servers.sort((a, b) => b.members - a.members).slice(0, 5);
    return i.reply(v2e([
      text('## Statistiques des bots'),
      sep(),
      text([
        `**Serveurs :** ${n(servers.length)}`,
        `**Membres :** ${n(members)}`,
        `**Bots en ligne :** ${n(botCount)}${personalBots ? ` (dont ${n(personalBots)} bot${personalBots > 1 ? 's' : ''} perso)` : ''}`,
        copies > servers.length ? `-# ${n(copies)} présences au total : un serveur où plusieurs bots sont présents n'est compté qu'une fois.` : null,
      ].filter(Boolean).join('\n')),
      owner && top.length ? sep() : null,
      owner && top.length ? text(`**Plus gros serveurs**\n${top.map((s, k) => `**${k + 1}.** ${s.name} — ${n(s.members)} membres${s.bots > 1 ? `, ${s.bots} bots` : ''}`).join('\n')}`) : null,
      text(`-# Bots connectés en ce moment · <t:${Math.floor(Date.now() / 1000)}:R>`)
    ]));
  }
};
