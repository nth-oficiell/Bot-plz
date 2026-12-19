const fs = require('fs');
const path = require('path');
const {
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, LabelBuilder,
  MediaGalleryBuilder, MediaGalleryItemBuilder
} = require('discord.js');
const config = require('../config');
const { data, save, genCode } = require('./db');
const { text, sep, row, ts } = require('./ui');
const runner = require('./runner');

const E = config.emojis;
const botsDir = path.join(__dirname, '..', config.botsFolder);
const sessions = new Map();
const getS = id => {
  if (!sessions.has(id)) sessions.set(id, { cart: [], renew: null });
  return sessions.get(id);
};

const products = () =>
  fs.existsSync(botsDir)
    ? fs.readdirSync(botsDir, { withFileTypes: true }).filter(d => d.isDirectory() && config.prices[d.name]).map(d => d.name).slice(0, 25)
    : [];
const price = (p, m) => config.prices[p]?.[m] ?? 0;
const durLabel = m => config.durations.find(d => d.months === m)?.label ?? `${m} mois`;
const fmt = n => `${Number(n.toFixed(2))}€`;
const lineTotal = i => price(i.product, i.months) * i.qty;
const total = items => items.reduce((a, i) => a + lineTotal(i), 0);
const count = items => items.reduce((a, i) => a + i.qty, 0);
const methodLabel = id => config.paymentMethods.find(m => m.id === id)?.label ?? id;
const addMonths = (t, m) => { const d = new Date(t); d.setMonth(d.getMonth() + m); return d.getTime(); };
const orderId = () => 'CMD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();

function buildCart(items) {
  const empty = items.length === 0;
  const lines = empty
    ? '*Votre panier est vide !*'
    : items.map(i => `- **${i.product}** - ${durLabel(i.months)} : \`${fmt(lineTotal(i))}\`${i.qty > 1 ? ` *(x${i.qty})*` : ''}`).join('\n');

  const select = new StringSelectMenuBuilder()
    .setCustomId('cart_remove')
    .setPlaceholder('Supprimer des articles')
    .setDisabled(empty)
    .setMinValues(1)
    .setMaxValues(empty ? 1 : items.length)
    .addOptions(
      empty
        ? [{ label: 'Aucun article', value: 'none' }]
        : items.map((i, k) => ({ label: `${i.product} - ${durLabel(i.months)}`.slice(0, 100), description: `x${i.qty}`, value: String(k) }))
    );

  const buttons = row(
    new ButtonBuilder().setCustomId('cart_add').setEmoji(E.add).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('cart_clear').setEmoji(E.trash).setStyle(ButtonStyle.Secondary).setDisabled(empty),
    new ButtonBuilder().setCustomId('cart_minus').setEmoji(E.minus).setStyle(ButtonStyle.Danger).setDisabled(empty),
    new ButtonBuilder().setCustomId('cart_checkout').setEmoji(E.cart).setStyle(ButtonStyle.Success).setDisabled(empty)
  );
  return [text(`## ${E.title} Votre panier`), sep(), text(lines), row(select), sep(), buttons];
}

const sel = (id, opts) => new StringSelectMenuBuilder().setCustomId(id).setPlaceholder('Fais un choix').addOptions(opts);

function addModal() {
  return new ModalBuilder()
    .setCustomId('cart_add_modal')
    .setTitle('Ajouter un bot à votre panier')
    .addLabelComponents(
      new LabelBuilder().setLabel('Quel bot souhaitez-vous acheter ?').setStringSelectMenuComponent(sel('product', products().map(p => ({ label: p, value: p })))),
      new LabelBuilder().setLabel('Pour combien de temps ?').setStringSelectMenuComponent(sel('months', config.durations.map(d => ({ label: d.label, value: String(d.months) })))),
      new LabelBuilder().setLabel('Combien de bots souhaitez-vous acheter ?').setStringSelectMenuComponent(
        sel('qty', Array.from({ length: config.maxBotsPerOrder }, (_, k) => ({ label: String(k + 1), value: String(k + 1), default: k === 0 })))
      )
    );
}

function removeModal(items) {
  return new ModalBuilder()
    .setCustomId('cart_remove_modal')
    .setTitle('Supprimer un bot de votre panier')
    .addLabelComponents(
      new LabelBuilder().setLabel('Quel bot souhaitez-vous supprimer ?').setStringSelectMenuComponent(
        sel('item', items.map((i, k) => ({ label: `${i.product} - ${durLabel(i.months)}`.slice(0, 100), description: `x${i.qty}`, value: String(k) })))
      )
    );
}

function buildRecap(items, source) {
  const n = count(items);
  const lines = items.map(i => `- **${i.product}** - ${durLabel(i.months)} : \`x${i.qty}\``).join('\n');
  const select = new StringSelectMenuBuilder()
    .setCustomId(`pay_method:${source}`)
    .setPlaceholder('Sélectionnez un moyen de paiement')
    .addOptions(config.paymentMethods.map(m => ({ label: m.label, value: m.id })));
  return [
    text(`## ${E.title} Récapitulatif de votre panier`),
    sep(),
    text(`**${n}** *article${n > 1 ? 's' : ''} pour un total de ${fmt(total(items))}*\n\n${lines}`),
    row(select),
    sep(),
    row(new ButtonBuilder().setCustomId(`pay_back:${source}`).setLabel('Retour').setStyle(ButtonStyle.Secondary))
  ];
}

function buildValidation(order, method) {
  return [
    text(`## ${E.title} Validation de votre panier`),
    sep(),
    text(
      `Pour finaliser votre achat, [veuillez cliquer sur le lien](${method.link}). Vous serez redirigé vers une page de paiement sécurisée.\n\n` +
      `**Référence de commande :** \`${order.id}\`\n\n` +
      `**Une fois le paiement effectué :**\n` +
      `- Cliquez sur **J'ai payé**, puis envoyez la capture d'écran de la preuve de paiement en message privé au bot.\n` +
      `- Dès que le paiement est accepté, vous recevez une confirmation en message privé.\n` +
      `- Sinon, vous pourrez retrouver vos bots avec la commande \`/mybots\`.\n\n` +
      `*Pour démarrer un bot personnalisable, [créez un token](${config.tokenGuideUrl}) et enregistrez-le avec* \`/changetoken\``
    ),
    sep(),
    row(
      new ButtonBuilder().setLabel('Procéder au paiement').setStyle(ButtonStyle.Link).setURL(method.link),
      new ButtonBuilder().setLabel('Voir le tutoriel').setStyle(ButtonStyle.Link).setURL(config.tutorialUrl),
      new ButtonBuilder().setCustomId(`order_paid:${order.id}`).setLabel("J'ai payé").setStyle(ButtonStyle.Primary)
    )
  ];
}

function buildRenewPick(userId) {
  const subs = data.subs.filter(s => s.ownerId === userId).sort((a, b) => a.id - b.id).slice(0, 25);
  if (!subs.length) return [text('## Renouveler vos bots'), sep(), text("*Vous n'avez aucun bot à renouveler.*")];
  const select = new StringSelectMenuBuilder()
    .setCustomId('renew_pick')
    .setPlaceholder('Choisissez le bot à renouveler')
    .addOptions(subs.map(s => ({
      label: `${s.id}) ${s.name ?? 'Non setup'}`.slice(0, 100),
      description: `${s.product}${s.expired ? ' - expiré' : ''}`,
      value: String(s.id)
    })));
  return [text('## Renouveler vos bots'), sep(), text('Choisissez le bot à renouveler.'), row(select)];
}

function buildRenewDur(sub, back = 'renew_back') {
  const select = new StringSelectMenuBuilder()
    .setCustomId(`renew_dur:${sub.id}`)
    .setPlaceholder('Pour combien de temps ?')
    .addOptions(config.durations.map(d => ({ label: d.label, description: fmt(price(sub.product, d.months)), value: String(d.months) })));
  return [
    text(`## Renouveler le bot n°${sub.id}`), sep(),
    text(`**Produit :** ${sub.product}\n**Expire :** <t:${ts(sub.expiresAt)}:R>`),
    row(select), sep(),
    row(new ButtonBuilder().setCustomId(back).setEmoji(E.back).setStyle(ButtonStyle.Secondary))
  ];
}

function proofView(o, state, by) {
  const items = o.items.map(i => `- **${i.product}** - ${durLabel(i.months)} : \`x${i.qty}\``).join('\n');
  const done = state !== 'pending';
  return [
    text('## Preuve de paiement'),
    sep(),
    text(
      `**Commande :** \`${o.id}\` (${o.kind === 'renew' ? 'renouvellement' : 'achat'})\n` +
      `**Client :** <@${o.userId}> (\`${o.userId}\`)\n` +
      `**Méthode :** ${methodLabel(o.method)}\n` +
      `**Total :** \`${fmt(o.total)}\`\n\n${items}`
    ),
    new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${o.proofName}`)),
    sep(),
    done ? text(state === 'accepted' ? `Paiement accepté par <@${by}>.` : `Paiement refusé par <@${by}>.`) : null,
    row(
      new ButtonBuilder().setCustomId(`order_accept:${o.id}`).setLabel('Paiement accepté').setStyle(ButtonStyle.Success).setDisabled(done),
      new ButtonBuilder().setCustomId(`order_refuse:${o.id}`).setLabel('Refuser').setStyle(ButtonStyle.Danger).setDisabled(done)
    )
  ];
}

function grantOrder(order) {
  const out = [];
  for (const it of order.items) {
    if (it.renewSubId) {
      const s = data.subs.find(x => x.id === it.renewSubId);
      if (!s) continue;
      s.expiresAt = addMonths(Math.max(Date.now(), s.expiresAt), it.months);
      s.expired = false;
      out.push({ sub: s, renewed: true });
    } else {
      for (let k = 0; k < it.qty; k++) {
        const s = {
          id: data.counter++, orderId: order.id, ownerId: order.userId, product: it.product,
          expiresAt: addMonths(Date.now(), it.months), token: null, name: null, appId: null,
          code: genCode(), status: runner.metaOf(it.product).defaultStatus ?? { type: 'Playing', text: '', presence: 'online' },
          expired: false, createdAt: Date.now()
        };
        data.subs.push(s);
        out.push({ sub: s, renewed: false });
      }
    }
  }
  save();
  return out;
}

module.exports = {
  getS, products, price, durLabel, fmt, total, count, methodLabel, orderId,
  buildCart, addModal, removeModal, buildRecap, buildValidation, buildRenewPick, buildRenewDur, proofView, grantOrder
};
