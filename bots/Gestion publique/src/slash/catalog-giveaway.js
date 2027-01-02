const { ChannelType } = require('discord.js');
const { P, respond, hasModAccess, parseDuration, fmtDuration } = require('../slash-core');
const giveaway = require('../giveaway');

const MIN_MS = 10 * 1000;
const MAX_MS = 60 * 24 * 3600 * 1000;

// Aucune couleur d'accent sur les containers de cette catégorie
const say = (i, title, body, extra = {}) => respond(i, { title, body, color: null, ephemeral: true, ...extra });
const fail = (i, message) => say(i, 'Erreur', message);
const allowed = i => hasModAccess(i.member, i.user, i.guildId, [P.ManageMessages]);
const deny = i => fail(i, "Tu n'as pas la permission d'utiliser cette commande.");

function giveawayOption(b, description) {
  return b.addStringOption(o => o.setName('giveaway').setDescription(description).setRequired(true).setAutocomplete(true));
}

function complete(filter) {
  return i => {
    const q = String(i.options.getFocused() || '').toLowerCase();
    const items = giveaway.list(i.guildId).filter(filter).filter(g => g.prize.toLowerCase().includes(q) || g.id.includes(q));
    return i.respond(items.slice(0, 25).map(g => ({
      name: `${g.prize} (${g.id})`.slice(0, 100),
      value: g.messageId
    })));
  };
}

function resolve(i) {
  const gw = giveaway.find(i.guildId, i.options.getString('giveaway'));
  if (!gw) throw new Error('Giveaway introuvable. Donne son ID ou l\'ID de son message.');
  return gw;
}

const active = g => !g.ended;
const ended = g => g.ended;

const defs = {};

defs.giveaway = {
  name: 'giveaway',
  description: 'Lancer un giveaway',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  greedy: 'prix',
  options: b => b
    .addStringOption(o => o.setName('duree').setDescription('Durée (ex : 30m, 2h, 1j)').setRequired(true))
    .addIntegerOption(o => o.setName('gagnants').setDescription('Nombre de gagnants (1 à 20)').setRequired(true).setMinValue(1).setMaxValue(20))
    .addStringOption(o => o.setName('prix').setDescription('Lot à gagner').setRequired(true).setMaxLength(100))
    .addChannelOption(o => o.setName('salon').setDescription('Salon du giveaway (par défaut : ici)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addRoleOption(o => o.setName('role').setDescription('Rôle requis pour participer')),
  execute: async i => {
    if (!allowed(i)) return deny(i);
    const durationMs = parseDuration(i.options.getString('duree'));
    if (!durationMs) return fail(i, 'Durée invalide. Exemples : `30m`, `2h`, `1j`.');
    if (durationMs < MIN_MS) return fail(i, 'La durée minimale est de 10 secondes.');
    if (durationMs > MAX_MS) return fail(i, 'La durée maximale est de 60 jours.');
    const winnersCount = i.options.getInteger('gagnants');
    if (!Number.isInteger(winnersCount) || winnersCount < 1 || winnersCount > 20) return fail(i, 'Le nombre de gagnants doit être entre 1 et 20.');
    const prize = String(i.options.getString('prix') || '').trim().slice(0, 100);
    if (!prize) return fail(i, 'Indique le lot à gagner.');
    const channel = i.options.getChannel('salon') || i.channel;
    if (!channel?.isTextBased?.()) return fail(i, 'Salon invalide.');
    const me = i.guild.members.me;
    if (!channel.permissionsFor(me)?.has([P.ViewChannel, P.SendMessages])) return fail(i, `Je ne peux pas envoyer de messages dans <#${channel.id}>.`);
    const role = i.options.getRole('role');
    const gw = await giveaway.create(i, { channel, prize, durationMs, winnersCount, roleId: role?.id });
    return say(i, 'Giveaway lancé', `**${gw.prize}** dans <#${channel.id}>\nDurée : ${fmtDuration(durationMs)} · Gagnants : ${winnersCount}\nID : \`${gw.id}\`\n${giveaway.link(gw)}`);
  }
};

defs.end = {
  name: 'end',
  description: 'Terminer un giveaway maintenant',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  options: b => giveawayOption(b, 'Giveaway à terminer'),
  autocomplete: complete(active),
  execute: async i => {
    if (!allowed(i)) return deny(i);
    const gw = resolve(i);
    if (gw.ended) return fail(i, 'Ce giveaway est déjà terminé.');
    const done = await giveaway.endGiveaway(i.client, gw);
    if (!done) return fail(i, 'Impossible de terminer ce giveaway pour le moment.');
    return say(i, 'Giveaway terminé', `**${gw.prize}** a été terminé.${gw.gone ? `\nSon ${gw.gone} avait été supprimé : l’organisateur est prévenu en message privé.` : ''}`);
  }
};

defs.pause = {
  name: 'pause',
  description: 'Mettre un giveaway en pause',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  options: b => giveawayOption(b, 'Giveaway à mettre en pause'),
  autocomplete: complete(g => !g.ended && !g.paused),
  execute: async i => {
    if (!allowed(i)) return deny(i);
    const gw = resolve(i);
    await giveaway.pause(i.client, gw);
    return say(i, 'Giveaway en pause', `**${gw.prize}** est en pause. Temps restant : ${fmtDuration(gw.remaining)}.`);
  }
};

defs.unpause = {
  name: 'unpause',
  description: 'Reprendre un giveaway en pause',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  options: b => giveawayOption(b, 'Giveaway à reprendre'),
  autocomplete: complete(g => !g.ended && g.paused),
  execute: async i => {
    if (!allowed(i)) return deny(i);
    const gw = resolve(i);
    await giveaway.unpause(i.client, gw);
    return say(i, 'Giveaway repris', `**${gw.prize}** reprend, fin <t:${Math.floor(gw.endAt / 1000)}:R>.`);
  }
};

defs.reroll = {
  name: 'reroll',
  description: 'Tirer de nouveaux gagnants pour un giveaway terminé',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  options: b => giveawayOption(b, 'Giveaway terminé')
    .addIntegerOption(o => o.setName('gagnants').setDescription('Nombre de gagnants à retirer').setMinValue(1).setMaxValue(20)),
  autocomplete: complete(ended),
  execute: async i => {
    if (!allowed(i)) return deny(i);
    const gw = resolve(i);
    if (!gw.ended) return fail(i, require('../owner').withPrefix("Ce giveaway n'est pas encore terminé. Utilise `+end` d'abord.", i.guildId));
    const winners = await giveaway.reroll(i.client, gw, i.options.getInteger('gagnants'));
    return say(i, 'Nouveau tirage', winners.length ? `${winners.length} nouveau(x) gagnant(s) tiré(s) pour **${gw.prize}**.` : 'Aucun autre participant valide.');
  }
};

defs.check = {
  name: 'check',
  description: 'Vérifier que les gagnants d’un giveaway respectent les conditions',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  options: b => b.addStringOption(o => o.setName('giveaway').setDescription('Giveaway (sinon le dernier terminé)').setAutocomplete(true)),
  autocomplete: complete(ended),
  execute: async i => {
    if (!allowed(i)) return deny(i);
    const ref = i.options.getString('giveaway');
    const gw = ref ? resolve(i) : giveaway.list(i.guildId).filter(ended).sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))[0];
    if (!gw) return fail(i, 'Aucun giveaway terminé sur ce serveur.');
    const view = await giveaway.checkView(i.guild, gw);
    return i.reply(view);
  }
};

defs.gwsignal = {
  name: 'gwsignal',
  description: 'Envoyer le panneau de signalement de giveaway',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageGuild,
  options: b => b.addChannelOption(o => o.setName('salon').setDescription('Salon du staff où arrivent les signalements').addChannelTypes(ChannelType.GuildText)),
  execute: i => require('../gwreport').command(i)
};

defs.list = {
  name: 'list',
  description: 'Lister les giveaways en cours du serveur',
  category: 'giveaway',
  prefixOnly: true,
  perms: P.ManageMessages,
  execute: i => {
    if (!allowed(i)) return deny(i);
    const items = giveaway.list(i.guildId).filter(active);
    if (!items.length) return say(i, 'Giveaways en cours', 'Aucun giveaway en cours.');
    const lines = items.slice(0, 20).map(g => {
      const when = g.paused ? `⏸️ en pause (${fmtDuration(g.remaining)} restantes)` : `fin <t:${Math.floor(g.endAt / 1000)}:R>`;
      return `• **${g.prize}** · ${when} · <#${g.channelId}> · ${g.participants.length} participant(s) · ${g.winnersCount} gagnant(s)\n└ ID \`${g.id}\` · ${giveaway.link(g)}`;
    });
    if (items.length > 20) lines.push(`… et ${items.length - 20} autre(s).`);
    return say(i, `Giveaways en cours (${items.length})`, lines.join('\n'));
  }
};

module.exports = defs;
