const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, v2e } = require('../utils/ui');
const S = require('../utils/shop');
const runner = require('../utils/runner');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stats')
    .setDescription('Afficher les statistiques de la boutique et des bots (owners)'),
  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));

    const now = Date.now();
    const subs = data.subs;
    const active = subs.filter(s => !s.expired && s.expiresAt > now);
    const expired = subs.filter(s => s.expired || s.expiresAt <= now);
    const suspended = subs.filter(s => s.suspended && !s.expired && s.expiresAt > now);
    const clients = new Set(active.map(s => s.ownerId)).size;
    const running = active.filter(s => runner.isRunning(s.id)).length;

    const accepted = data.orders.filter(o => o.status === 'accepted');
    const revenue = accepted.reduce((a, o) => a + (Number(o.total) || 0), 0);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const revenueMonth = accepted.filter(o => (o.createdAt || 0) >= monthStart.getTime()).reduce((a, o) => a + (Number(o.total) || 0), 0);
    const pending = data.orders.filter(o => ['awaiting_payment', 'awaiting_proof', 'proof_sent'].includes(o.status)).length;
    const refused = data.orders.filter(o => o.status === 'refused').length;

    const sold = new Map();
    for (const o of accepted) {
      for (const it of o.items || []) sold.set(it.product, (sold.get(it.product) || 0) + (it.qty || 1));
    }
    const top = [...sold.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const soon = active.filter(s => s.expiresAt - now <= 7 * 24 * 60 * 60 * 1000);
    const coupons = Object.values(data.coupons || {});

    return i.reply(v2e([
      text('## Statistiques'),
      sep(),
      text(
        `**Revenus totaux :** \`${S.fmt(revenue)}\`\n` +
        `**Revenus ce mois :** \`${S.fmt(revenueMonth)}\`\n` +
        `**Commandes :** ${data.orders.length} au total · ${accepted.length} acceptées · ${pending} en attente · ${refused} refusées`
      ),
      sep(),
      text(
        `**Clients actifs :** ${clients}\n` +
        `**Bots actifs :** ${active.length} · en ligne : ${running} · suspendus : ${suspended.length}\n` +
        `**Bots expirés :** ${expired.length}\n` +
        `**Expirent sous 7 jours :** ${soon.length}\n` +
        `**Codes promo :** ${coupons.length} (${coupons.filter(c => c.active !== false && !(c.expiresAt && c.expiresAt < now) && !(c.maxUses > 0 && (c.uses || 0) >= c.maxUses)).length} actifs)`
      ),
      top.length ? sep() : null,
      top.length ? text(`**Meilleures ventes :**\n${top.map(([p, q]) => `- ${p} : \`x${q}\``).join('\n')}`) : null,
      data.maintenance?.enabled ? text('> ⚠️ **Maintenance en cours**') : null
    ].filter(Boolean)));
  }
};
