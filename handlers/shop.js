const path = require('path');
const { AttachmentBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, file, fit, v2, v2e } = require('../utils/ui');
const S = require('../utils/shop');
const runner = require('../utils/runner');
const rewards = require('../utils/rewards');
const { ts } = require('../utils/ui');

const { isStaff: staffCheck } = require('../utils/perms');
const isStaff = i => staffCheck(i.member, i.user);

const dm = async (client, id, payload) => {
  try { const u = client.users.cache.get(id) ?? await client.users.fetch(id); await u.send(payload); return true; } catch { return false; }
};
// La commande est déjà enregistrée : une interaction expirée ne doit pas empêcher la suite.
const answer = (i, payload) => i.update(payload).catch(() => i.message?.edit(payload).catch(() => {}));
const findOrder = id => data.orders.find(o => o.id === id);
const maintenance = () => S.maintenanceInfo();
const maintenanceReply = i => {
  const m = maintenance();
  if (!m) return false;
  const reply = v2e([
    text('## Maintenance en cours'),
    sep(),
    text(m.message || 'Les achats et renouvellements sont temporairement suspendus. Merci de réessayer plus tard.')
  ]);
  if (i.deferred || i.replied) i.followUp(reply).catch(() => {});
  else i.reply(reply).catch(() => {});
  return true;
};
const refreshCouponView = (i, s, source) => {
  if (source === 'renew' && s.renew?.items?.length) return i.update(v2(S.buildRecap(s.renew.items, 'renew', s.coupon)));
  return i.update(v2(S.buildCart(s.cart, s.coupon)));
};

module.exports = {
  cart_add: async i => {
    if (maintenanceReply(i)) return;
    if (!S.products().length) return i.reply(v2e([text('Aucun bot disponible pour le moment.')]));
    const s = S.getS(i.user.id);
    if (s.cart.length >= 25) return i.reply(v2e([text('Votre panier est plein.')]));
    return i.showModal(S.addModal());
  },

  cart_add_modal: async i => {
    if (maintenanceReply(i)) return;
    const product = i.fields.getStringSelectValues('product')[0];
    if (S.isHiddenProduct(product)) return i.reply(v2e([text("Ce bot n'est plus disponible à l'achat.")]));
    const months = Number(i.fields.getStringSelectValues('months')[0]);
    const qty = Number(i.fields.getStringSelectValues('qty')[0]);
    if (!(S.price(product, months) > 0)) return i.reply(v2e([text("Cette durée n'est pas vendue pour ce bot.")]));
    const s = S.getS(i.user.id);
    const ex = s.cart.find(x => x.product === product && x.months === months);
    if (!ex && s.cart.length >= 25) return i.reply(v2e([text('Votre panier est plein.')]));
    if (ex) ex.qty += qty; else s.cart.push({ product, months, qty });
    s.touched = Date.now(); s.reminded = false;
    return i.update(v2(S.buildCart(s.cart, s.coupon)));
  },

  cart_clear: i => {
    const s = S.getS(i.user.id);
    s.cart = [];
    s.coupon = null;
    return i.update(v2(S.buildCart(s.cart, s.coupon)));
  },

  cart_minus: i => {
    const s = S.getS(i.user.id);
    if (!s.cart.length) return i.update(v2(S.buildCart(s.cart, s.coupon)));
    return i.showModal(S.removeModal(s.cart));
  },

  cart_remove_modal: i => {
    const s = S.getS(i.user.id);
    s.cart.splice(Number(i.fields.getStringSelectValues('item')[0]), 1);
    s.touched = Date.now(); s.reminded = false;
    if (!s.cart.length) s.coupon = null;
    return i.update(v2(S.buildCart(s.cart, s.coupon)));
  },

  cart_remove: i => {
    const s = S.getS(i.user.id);
    [...i.values].map(Number).sort((a, b) => b - a).forEach(k => s.cart.splice(k, 1));
    if (!s.cart.length) s.coupon = null;
    return i.update(v2(S.buildCart(s.cart, s.coupon)));
  },

  cart_checkout: i => {
    if (maintenanceReply(i)) return;
    const s = S.getS(i.user.id);
    if (!s.cart.length) return i.update(v2(S.buildCart(s.cart, s.coupon)));
    return i.update(v2(S.buildRecap(s.cart, 'cart', s.coupon)));
  },

  cart_coupon: (i, source = 'cart') => {
    const s = S.getS(i.user.id);
    const items = source === 'renew' ? (s.renew?.items || []) : s.cart;
    if (!items.length) return i.reply(v2e([text('Ajoutez d\'abord un article avant d\'utiliser un code promo.')]));
    return i.showModal(S.couponModal(source));
  },

  cart_coupon_modal: async (i, source = 'cart') => {
    const s = S.getS(i.user.id);
    const items = source === 'renew' ? (s.renew?.items || []) : s.cart;
    if (!items.length) return i.reply(v2e([text('Ajoutez d\'abord un article avant d\'utiliser un code promo.')]));
    const code = S.normalizeCode(i.fields.getTextInputValue('code'));
    const st = S.couponState(code);
    if (!st.ok) return i.reply(v2e([text('## Code promo invalide'), sep(), text(st.error)]));
    s.coupon = code;
    return refreshCouponView(i, s, source);
  },

  cart_coupon_clear: (i, source = 'cart') => {
    const s = S.getS(i.user.id);
    s.coupon = null;
    return refreshCouponView(i, s, source);
  },

  pay_back: (i, source) => {
    const s = S.getS(i.user.id);
    if (source === 'renew') return i.update(v2(S.buildRenewPick(i.user.id)));
    return i.update(v2(S.buildCart(s.cart, s.coupon)));
  },

  pay_method: async (i, source) => {
    if (maintenanceReply(i)) return;
    const s = S.getS(i.user.id);
    const items = source === 'renew' ? s.renew?.items : s.cart;
    if (!items?.length) return i.update(v2(S.buildCart(s.cart, s.coupon)));
    // Un prix retiré entre-temps : la commande partirait à 0 €.
    const free = items.find(x => !(S.price(x.product, x.months) > 0));
    if (free) return i.reply(v2e([text(`**${free.product}** n'a plus de prix pour cette durée. Reprends ta commande, ou ouvre un ticket avec \`/ticket\`.`)]));
    let coupon = null;
    if (s.coupon) {
      const st = S.couponState(s.coupon);
      if (!st.ok) {
        s.coupon = null;
        return i.update(v2(S.buildRecap(items, source, null, `${st.error} Le code a été retiré, vérifie le total puis choisis ton moyen de paiement.`)));
      }
      coupon = st.coupon;
    }
    const method = require('../config').paymentMethods.find(m => m.id === i.values[0]);
    if (!method) return i.reply(v2e([text('Moyen de paiement introuvable.')]));
    const base = S.subtotal(items);
    const finalTotal = S.total(items, coupon);
    const order = {
      id: S.orderId(), userId: i.user.id, kind: source === 'renew' ? 'renew' : 'buy',
      items: items.map(x => ({ ...x })), subtotal: base, total: finalTotal,
      coupon: coupon ? S.normalizeCode(s.coupon) : null, bulk: S.bulkOff(items), discount: Math.round((base - S.bulkOff(items) - finalTotal) * 100) / 100,
      method: method.id, status: 'awaiting_payment', createdAt: Date.now()
    };
    data.orders.push(order);
    save();
    s.coupon = null;
    if (source === 'renew') s.renew = null; else s.cart = [];
    return i.update(v2(S.buildValidation(order, method)));
  },

  order_paid: async (i, id) => {
    const o = findOrder(id);
    if (!o || o.userId !== i.user.id) return i.reply(v2e([text('Commande introuvable.')]));
    // « J'ai payé » sur une commande annulée faute de paiement : elle repart.
    if (!['awaiting_payment', 'awaiting_proof', 'abandoned'].includes(o.status)) return i.reply(v2e([text('Cette commande a déjà été traitée.')]));
    if (o.status !== 'awaiting_proof') {
      o.status = 'awaiting_proof';
      save();
    }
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
    o.acceptedAt = Date.now();
    save();
    // Réponse d'abord : les messages privés prennent plus que les 3 secondes laissées par Discord.
    await answer(i, v2(S.proofView(o, 'accepted', i.user.id)));
    const extras = rewards.afterOrder(o, granted);
    for (const g of granted) {
      if (g.sub.token && !g.sub.expired && !g.sub.suspended) runner.start(g.sub);
    }
    const lines = fit(granted.map(g => g.renewed
      ? `- **${g.sub.product}** n°${g.sub.id} renouvelé, expire <t:${ts(g.sub.expiresAt)}:R>`
      : `- **${g.sub.product}** n°${g.sub.id} - expire <t:${ts(g.sub.expiresAt)}:R>\n  Code de récupération : \`${g.sub.code}\``), '\n', 3000);
    await dm(i.client, o.userId, v2([
      text('## Paiement accepté'),
      sep(),
      text(`Votre paiement a été accepté (commande \`${o.id}\`).\n\n${lines}\n\n**Pour démarrer votre bot :** faites \`/changetoken\`, choisissez le bot non setup puis collez le token.\nRetrouvez vos bots avec \`/mybots\`.\n\n-# Conservez vos codes de récupération : ils servent à \`/recupbot\` si votre compte Discord est banni et expirent avec l'abonnement.`)
    ]));
    // Le reçu en PDF, puis les cadeaux (fidélité, parrainage) à chaque personne concernée.
    await dm(i.client, o.userId, { ...v2([text('## Ton reçu'), sep(), file(`recu-${o.id}.pdf`)]), files: [new AttachmentBuilder(rewards.receipt(o, granted), { name: `recu-${o.id}.pdf` })] });
    for (const e of extras) await dm(i.client, e.to, v2([text(e.text)]));
    if (granted.some(g => !g.renewed)) await dm(i.client, o.userId, v2([
      text('## 🚀 Guide de démarrage'), sep(),
      text([
        '**1.** Va sur <https://discord.com/developers/applications> et clique sur **New Application**.',
        '**2.** Onglet **Bot** : clique sur **Reset Token**, puis copie le token. Ne le donne à personne.',
        '**3.** Toujours dans **Bot**, active les trois **Privileged Gateway Intents**.',
        '**4.** Ici, fais `/changetoken`, choisis ton nouveau bot et colle le token.',
        '**5.** Invite-le : onglet **OAuth2**, puis **URL Generator**, coche `bot`, `applications.commands` et **Administrator**, ouvre le lien. Ensuite fais `+help` sur ton serveur.',
        '',
        '-# Un souci ? Ouvre un ticket avec `/ticket`. Tu peux suivre l’état des bots sur la page publique `/statut` du panel.'
      ].join('\n'))
    ]));
  },

  order_refuse: async (i, id) => {
    if (!isStaff(i)) return i.reply(v2e([text("Vous n'avez pas la permission.")]));
    const o = findOrder(id);
    if (!o || o.status !== 'proof_sent') return i.reply(v2e([text('Commande déjà traitée.')]));
    o.status = 'refused';
    save();
    await answer(i, v2(S.proofView(o, 'refused', i.user.id)));
    await dm(i.client, o.userId, v2([
      text('## Paiement refusé'),
      sep(),
      text(`Votre preuve de paiement pour la commande \`${o.id}\` a été refusée. Contactez le support ou refaites une commande.`)
    ]));
  },

  _forwardProof: async (client, msg, att, order) => {
    const ext = path.extname(att.name || '') || '.png';
    order.proofName = `proof_${order.id}${ext}`;
    order.status = 'proof_sent';
    order.proofAt = Date.now();
    save();
    const ch = client.channels.cache.get(config.channels.paiement) ?? await client.channels.fetch(config.channels.paiement);
    const sent = await ch.send({
      ...v2(S.proofView(order, 'pending')),
      files: [new AttachmentBuilder(att.url, { name: order.proofName })]
    });
    order.proofUrl = sent.url;
    save();
  }
};
