const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, ts, v2e } = require('../utils/ui');
const S = require('../utils/shop');

const label = c => `${S.normalizeCode(c.code)} : ${c.type === 'percent' ? `-${Number(c.value)}%` : `-${S.fmt(c.value)}`}`;
const status = c => {
  const st = S.couponState(c.code);
  return st.ok ? 'actif' : st.error;
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('coupon')
    .setDescription('Gérer les codes promo de la boutique (owners)')
    .addSubcommand(sc => sc
      .setName('creer')
      .setDescription('Créer un code promo')
      .addStringOption(o => o.setName('code').setDescription('Code du coupon (ex: NOEL10)').setRequired(true).setMaxLength(32))
      .addStringOption(o => o.setName('type').setDescription('Type de réduction').setRequired(true)
        .addChoices({ name: 'Pourcentage', value: 'percent' }, { name: 'Montant en euros', value: 'amount' }))
      .addNumberOption(o => o.setName('valeur').setDescription('Valeur de la réduction').setRequired(true).setMinValue(0.01))
      .addIntegerOption(o => o.setName('utilisations_max').setDescription('0 = illimité').setMinValue(0).setMaxValue(1000000))
      .addIntegerOption(o => o.setName('duree_jours').setDescription('0 = sans expiration').setMinValue(0).setMaxValue(3650)))
    .addSubcommand(sc => sc
      .setName('supprimer')
      .setDescription('Supprimer un code promo')
      .addStringOption(o => o.setName('code').setDescription('Code du coupon').setRequired(true).setAutocomplete(true)))
    .addSubcommand(sc => sc
      .setName('info')
      .setDescription('Afficher les détails d\'un code promo')
      .addStringOption(o => o.setName('code').setDescription('Code du coupon').setRequired(true).setAutocomplete(true)))
    .addSubcommand(sc => sc.setName('liste').setDescription('Lister tous les codes promo')),

  autocomplete: i => {
    const q = i.options.getFocused().toString().toUpperCase();
    const list = Object.keys(data.coupons || {})
      .filter(c => c.includes(q))
      .slice(0, 25)
      .map(c => ({ name: c, value: c }));
    return i.respond(list);
  },

  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    data.coupons ??= {};
    const sub = i.options.getSubcommand();

    if (sub === 'creer') {
      const code = S.normalizeCode(i.options.getString('code'));
      if (!/^[A-Z0-9_-]{2,32}$/.test(code)) return i.reply(v2e([text('Code invalide : utilisez 2 à 32 caractères (lettres, chiffres, - ou _).')]));
      if (data.coupons[code]) return i.reply(v2e([text('Ce code promo existe déjà.')]));
      const type = i.options.getString('type');
      const value = Math.round(i.options.getNumber('valeur') * 100) / 100;
      if (type === 'percent' && value > 100) return i.reply(v2e([text('Une réduction en pourcentage ne peut pas dépasser 100 %.')]));
      const maxUses = i.options.getInteger('utilisations_max') ?? 0;
      const days = i.options.getInteger('duree_jours') ?? 0;
      const coupon = {
        code,
        type,
        value,
        maxUses,
        uses: 0,
        expiresAt: days > 0 ? Date.now() + days * 24 * 60 * 60 * 1000 : null,
        active: true,
        createdBy: i.user.id,
        createdAt: Date.now()
      };
      data.coupons[code] = coupon;
      save();
      return i.reply(v2e([
        text('## Code promo créé'),
        sep(),
        text(
          `**Code :** \`${code}\`\n` +
          `**Réduction :** ${type === 'percent' ? `${value} %` : S.fmt(value)}\n` +
          `**Utilisations max :** ${maxUses > 0 ? maxUses : 'illimitées'}\n` +
          `**Expiration :** ${coupon.expiresAt ? `<t:${Math.floor(coupon.expiresAt / 1000)}:f> (<t:${Math.floor(coupon.expiresAt / 1000)}:R>)` : 'jamais'}`
        )
      ]));
    }

    if (sub === 'supprimer') {
      const code = S.normalizeCode(i.options.getString('code'));
      if (!data.coupons[code]) return i.reply(v2e([text('Code promo introuvable.')]));
      delete data.coupons[code];
      save();
      return i.reply(v2e([text(`Le code promo \`${code}\` a été supprimé.`)]));
    }

    if (sub === 'info') {
      const code = S.normalizeCode(i.options.getString('code'));
      const c = data.coupons[code];
      if (!c) return i.reply(v2e([text('Code promo introuvable.')]));
      return i.reply(v2e([
        text(`## Code promo \`${code}\``),
        sep(),
        text(
          `**Réduction :** ${c.type === 'percent' ? `${Number(c.value)} %` : S.fmt(c.value)}\n` +
          `**Utilisations :** ${c.uses || 0}/${c.maxUses > 0 ? c.maxUses : '∞'}\n` +
          `**Expiration :** ${c.expiresAt ? `<t:${Math.floor(c.expiresAt / 1000)}:f>` : 'jamais'}\n` +
          `**Statut :** ${status(c)}\n` +
          `**Créé par :** <@${c.createdBy}> <t:${Math.floor((c.createdAt || c.expiresAt || Date.now()) / 1000)}:R>`
        )
      ]));
    }

    const list = Object.values(data.coupons).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return i.reply(v2e([
      text('## Codes promo'),
      sep(),
      text(list.length
        ? list.slice(0, 50).map(c => `- ${label(c)} · ${c.uses || 0}/${c.maxUses > 0 ? c.maxUses : '∞'}${c.expiresAt ? ` · expire <t:${Math.floor(c.expiresAt / 1000)}:R>` : ''} · ${status(c)}`).join('\n')
        : '*Aucun code promo pour le moment.*')
    ]));
  }
};
