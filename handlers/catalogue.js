const { text, v2eph } = require('../utils/ui');
const S = require('../utils/shop');
const C = require('../utils/catalogue');

const gone = i => i.reply(v2eph([text("Ce bot n'est plus disponible à l'achat.")]));

module.exports = {
  cat_pick: async i => {
    const name = i.values[0];
    // Réaffiche le panneau pour vider le menu (on peut rechoisir le même bot) et le tenir à jour.
    await i.update(C.panel());
    if (!C.list().includes(name)) return i.followUp(v2eph([text("Ce bot n'est plus disponible à l'achat.")]));
    return i.followUp(C.sheet(name));
  },

  cat_add: (i, name) => {
    const m = S.maintenanceInfo();
    if (m) return i.reply(v2eph([text(m.message || 'Les achats sont temporairement suspendus.')]));
    const months = Number(i.values[0]);
    if (!C.list().includes(name) || !C.offers(name).some(d => d.months === months)) return gone(i);
    const s = S.getS(i.user.id);
    const existing = s.cart.find(x => x.product === name && x.months === months);
    if (!existing && s.cart.length >= 25) return i.reply(v2eph([text('Votre panier est plein.')]));
    if (existing) existing.qty += 1; else s.cart.push({ product: name, months, qty: 1 });
    s.touched = Date.now(); s.reminded = false;
    return i.reply(v2eph(S.buildCart(s.cart, s.coupon)));
  }
};
