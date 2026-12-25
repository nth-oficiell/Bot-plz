const { SlashCommandBuilder } = require('discord.js');
const crypto = require('crypto');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2e, v2eph } = require('../utils/ui');
const S = require('../utils/shop');

// Une carte cadeau est un code promo en euros, valable une seule fois, à offrir.
module.exports = {
  data: new SlashCommandBuilder()
    .setName('cartecadeau')
    .setDescription('Créer une carte cadeau (owners)')
    .addNumberOption(o => o.setName('montant').setDescription('Montant en euros').setRequired(true).setMinValue(1).setMaxValue(500))
    .addIntegerOption(o => o.setName('duree_jours').setDescription('Validité en jours (0 = sans fin)').setMinValue(0).setMaxValue(3650)),
  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Seuls les owners peuvent créer une carte cadeau.')]));
    const value = Math.round(i.options.getNumber('montant') * 100) / 100;
    const days = i.options.getInteger('duree_jours') ?? 365;
    let code;
    do { code = 'CADEAU-' + crypto.randomBytes(4).toString('hex').toUpperCase(); } while (data.coupons?.[code]);
    (data.coupons ??= {})[code] = { code, type: 'amount', value, maxUses: 1, uses: 0, gift: true,
      expiresAt: days > 0 ? Date.now() + days * 86400000 : null, active: true, createdBy: i.user.id, createdAt: Date.now() };
    save();
    return i.reply({ ...v2eph([
      text('## 🎁 Carte cadeau créée'), sep(),
      text(`Code : \`${code}\`\nMontant : **${S.fmt(value)}**${days > 0 ? `\nValable jusqu’au <t:${Math.floor((Date.now() + days * 86400000) / 1000)}:D>` : ''}\n\nLa personne l’entre comme code promo dans son panier. Il marche une seule fois.`)
    ]) });
  }
};
