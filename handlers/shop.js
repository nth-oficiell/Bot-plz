const path = require('path');
const { AttachmentBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const S = require('../utils/shop');
const runner = require('../utils/runner');
const { ts } = require('../utils/ui');

const { isStaff: staffCheck } = require('../utils/perms');
const isStaff = i => staffCheck(i.member, i.user);

const dm = async (client, id, payload) => {
  try { const u = await client.users.fetch(id); await u.send(payload); return true; } catch { return false; }
};
const findOrder = id => data.orders.find(o => o.id === id);

module.exports = {
  cart_add: async i => {
    if (!S.products().length) return i.reply(v2e([text('Aucun bot disponible pour le moment.')]));
    const s = S.getS(i.user.id);
    if (s.cart.length >= 25) return i.reply(v2e([text('Votre panier est plein.')]));
    return i.showModal(S.addModal());
  },

  cart_add_modal: async i => {
    const product = i.fields.getStringSelectValues('product')[0];
    const months = Number(i.fields.getStringSelectValues('months')[0]);
    const qty = Number(i.fields.getStringSelectValues('qty')[0]);
    const s = S.getS(i.user.id);
    const ex = s.cart.find(x => x.product === product && x.months === months);
    if (ex) ex.qty += qty; else s.cart.push({ product, months, qty });
    return i.update(v2(S.buildCart(s.cart)));
  },

  cart_clear: i => {
    const s = S.getS(i.user.id);
    s.cart = [];
    return i.update(v2(S.buildCart(s.cart)));
  },

  cart_minus: i => {
    const s = S.getS(i.user.id);
    if (!s.cart.length) return i.update(v2(S.buildCart(s.cart)));
    return i.showModal(S.removeModal(s.cart));
  },

  cart_remove_modal: i => {
    const s = S.getS(i.user.id);
    s.cart.splice(Number(i.fields.getStringSelectValues('item')[0]), 1);
    return i.update(v2(S.buildCart(s.cart)));
  },

  cart_remove: i => {
    const s = S.getS(i.user.id);
    [...i.values].map(Number).sort((a, b) => b - a).forEach(k => s.cart.splice(k, 1));
    return i.update(v2(S.buildCart(s.cart)));
  },

  cart_checkout: i => {
    const s = S.getS(i.user.id);
    if (!s.cart.length) return i.update(v2(S.buildCart(s.cart)));
    return i.update(v2(S.buildRecap(s.cart, 'cart')));
  },

  pay_back: (i, source) => {
    const s = S.getS(i.user.id);
    if (source === 'renew') return i.update(v2(S.buildRenewPick(i.user.id)));
    return i.update(v2(S.buildCart(s.cart)));
  },

  pay_method: async (i, source) => {
    const s = S.getS(i.user.id);
    const items = source === 'renew' ? s.renew?.items : s.cart;
    if (!items?.length) return i.update(v2(S.buildCart(s.cart)));
    const method = config.paymentMethods.find(m => m.id === i.values[0]);
    const order = {
      id: S.orderId(), userId: i.user.id, kind: source === 'renew' ? 'renew' : 'buy',
      items: items.map(x => ({ ...x })), total: S.total(items), method: method.id,
      status: 'awaiting_payment', createdAt: Date.now()
    };
    data.orders.push(order);
    save();
    if (source === 'renew') s.renew = null; else s.cart = [];
    return i.update(v2(S.buildValidation(order, method)));
  },

  order_paid: async (i, id) => {
    const o = findOrder(id);
    if (!o || o.userId !== i.user.id) return i.reply(v2e([text('Commande introuvable.')]));
    if (!['awaiting_payment', 'awaiting_proof'].includes(o.status)) return i.reply(v2e([text('Cette commande a déjà été traitée.')]));
    o.status = 'awaiting_proof';
    save();
    const ok = await dm(i.client, i.user.id, v2([
      text('## Preuve de paiement'),
      sep(),
      text(`**Commande :** \`${o.id}\`\n**Total :** \`${S.fmt(o.total)}\`\n\nEnvoyez ici, en message privé, une **capture d'écran** de la preuve de votre paiement. Elle sera transmise automatiquement à l'équipe pour validation.`)
    ]));
    return i.reply(v2e([text(ok
      ? "Un message vient de vous être envoyé en message privé. Envoyez-y la capture d'écran de votre paiement."
      : 'Impossible de vous écrire en message privé. Ouvrez vos messages privés puis cliquez à nouveau sur le bouton.')]));
  },

  order_accept: async (i, id) => {
    if (!isStaff(i)) return i.reply(v2e([text("Vous n'avez pas la permission.")]));
    const o = findOrder(id);
    if (!o || o.status !== 'proof_sent') return i.reply(v2e([text('Commande déjà traitée.')]));
    const granted = S.grantOrder(o);
    o.status = 'accepted';
    save();
    for (const g of granted) {
      if (g.sub.token && !g.sub.expired) runner.start(g.sub);
    }
    const lines = granted.map(g => g.renewed
      ? `- **${g.sub.product}** n°${g.sub.id} renouvelé, expire <t:${ts(g.sub.expiresAt)}:R>`
      : `- **${g.sub.product}** n°${g.sub.id} - expire <t:${ts(g.sub.expiresAt)}:R>\n  Code de récupération : \`${g.sub.code}\``).join('\n');
    await dm(i.client, o.userId, v2([
      text('## Paiement accepté'),
      sep(),
      text(`Votre paiement a été accepté (commande \`${o.id}\`).\n\n${lines}\n\n**Pour démarrer votre bot :** faites \`/changetoken\`, choisissez le bot non setup puis collez le token.\nRetrouvez vos bots avec \`/mybots\`.\n\n-# Conservez vos codes de récupération : ils servent à \`/recupbot\` si votre compte Discord est banni et expirent avec l'abonnement.`)
    ]));
    return i.update(v2(S.proofView(o, 'accepted', i.user.id)));
  },

  order_refuse: async (i, id) => {
    if (!isStaff(i)) return i.reply(v2e([text("Vous n'avez pas la permission.")]));
    const o = findOrder(id);
    if (!o || o.status !== 'proof_sent') return i.reply(v2e([text('Commande déjà traitée.')]));
    o.status = 'refused';
    save();
    await dm(i.client, o.userId, v2([
      text('## Paiement refusé'),
      sep(),
      text(`Votre preuve de paiement pour la commande \`${o.id}\` a été refusée. Contactez le support ou refaites une commande.`)
    ]));
    return i.update(v2(S.proofView(o, 'refused', i.user.id)));
  },

  _forwardProof: async (client, msg, att, order) => {
    const ext = path.extname(att.name || '') || '.png';
    order.proofName = `proof_${order.id}${ext}`;
    order.status = 'proof_sent';
    save();
    const ch = await client.channels.fetch(config.channels.paiement);
    await ch.send({
      ...v2(S.proofView(order, 'pending')),
      files: [new AttachmentBuilder(att.url, { name: order.proofName })]
    });
  }
};
