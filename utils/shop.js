const fs = require('fs');
const path = require('path');
const {
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, LabelBuilder,
  TextInputBuilder, TextInputStyle, MediaGalleryBuilder, MediaGalleryItemBuilder
} = require('discord.js');
const configPath = require.resolve('../config');
let config = {};
let cfgMtime = -1;
let E = {};
let botsDir = path.join(__dirname, '..', 'bots');
const { data, save, genCode } = require('./db');
const { text, sep, row, ts } = require('./ui');
const runner = require('./runner');
const { addMonths } = require('./dates');

// Relit config.js depuis le disque (sans redemarrer le manager), meme si un autre module l'avait deja charge en cache.
// La verification disque est limitee a une fois toutes les 2 secondes pour ne pas ralentir le panneau.
const productsCache = { at: 0, names: [] };
let lastCfgCheck = 0;
function refreshConfig(force = false) {
  const now = Date.now();
  if (!force && now - lastCfgCheck < 2000) return;
  lastCfgCheck = now;
  try {
    const m = fs.statSync(configPath).mtimeMs;
    if (force || m !== cfgMtime) {
      delete require.cache[configPath];
      config = require('../config');
      cfgMtime = m;
      E = config.emojis || E;
      botsDir = path.join(__dirname, '..', config.botsFolder || 'bots');
      productsCache.at = 0;
    }
  } catch {}
}
refreshConfig(true);
const sessions = new Map();
const getS = id => {
  if (!sessions.has(id)) sessions.set(id, { cart: [], renew: null, coupon: null });
  return sessions.get(id);
};

// Bots cachés de /buybots : ils restent disponibles dans /add bot et pour le renouvellement.
const HIDDEN_PRODUCTS = ['Event', 'Ghost backup JS', 'Gestion V4', 'Gestion publique', 'OAuth2 Restore', 'Everyone', 'Dmall', 'Tribunal'];
const isHiddenProduct = name => HIDDEN_PRODUCTS.includes(name);

const readProducts = includeHidden => {
  refreshConfig();
  const now = Date.now();
  if (now - productsCache.at > 10000) {
    productsCache.at = now;
    productsCache.names = fs.existsSync(botsDir)
      ? fs.readdirSync(botsDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && config.prices[d.name])
        .map(d => d.name).slice(0, 25)
      : [];
  }
  const names = [...(productsCache.names || []), ...Object.keys(PACKS)];
  return { names, list: includeHidden ? names : names.filter(n => !isHiddenProduct(n)) };
};
// Bots achetables (boutique /buybot) : les bots retires de la vente sont masques.
const products = () => readProducts(false).list;
// Tous les bots, y compris ceux retires de la vente (/add bot pour les owners).
const allProducts = () => readProducts(true).names.filter(n => !isPack(n));
// Packs : plusieurs bots vendus ensemble. À l'achat, chaque bot du pack devient un abonnement à part.
const PACKS = {
  'Pack Complet': {
    bots: ['Shield', 'Gestion', 'Sanction', 'Blacklist', 'Giveaway', 'Voice Master'],
    prices: { 1: 4.5, 2: 9, 3: 13.5, 6: 27, 12: 54 },
  },
};
const isPack = p => Object.prototype.hasOwnProperty.call(PACKS, p);
const price = (p, m) => { refreshConfig(); if (isPack(p)) return PACKS[p].prices[m] ?? 0; return config.prices[p]?.[m] ?? 0; };
const durLabel = m => { refreshConfig(); return config.durations.find(d => d.months === m)?.label ?? `${m} mois`; };
const fmt = n => `${Number(Number(n || 0).toFixed(2))}€`;
const lineTotal = i => price(i.product, i.months) * i.qty;
const subtotal = items => items.reduce((a, i) => a + lineTotal(i), 0);
const count = items => items.reduce((a, i) => a + i.qty, 0);
const methodLabel = id => { refreshConfig(); return config.paymentMethods.find(m => m.id === id)?.label ?? id; };
const orderId = () => 'CMD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase();

const coupons = () => (data.coupons ??= {});
const normalizeCode = code => String(code || '').trim().toUpperCase();
const couponState = code => {
  const key = normalizeCode(code);
  const coupon = coupons()[key];
  if (!key || !coupon) return { ok: false, error: 'Code promo introuvable.' };
  if (coupon.active === false) return { ok: false, error: 'Ce code promo est désactivé.' };
  if (coupon.expiresAt && coupon.expiresAt < Date.now()) return { ok: false, error: 'Ce code promo a expiré.' };
  // Les commandes pas encore validées comptent aussi : un code à usage unique ne sert pas à deux paniers en même temps.
  const pending = (data.orders || []).filter(o => o.coupon === key && ['awaiting_payment', 'awaiting_proof', 'proof_sent'].includes(o.status)).length;
  if (coupon.maxUses > 0 && (coupon.uses || 0) + pending >= coupon.maxUses) return { ok: false, error: "Ce code promo a atteint sa limite d'utilisation." };
  return { ok: true, code: key, coupon };
};
const resolveCoupon = code => {
  if (!code) return null;
  const st = couponState(code);
  return st.ok ? st.coupon : null;
};
const couponDiscount = (coupon, base) => {
  if (!coupon) return 0;
  const raw = coupon.type === 'percent' ? base * (coupon.value / 100) : coupon.value;
  return Math.max(0, Math.min(base, Math.round(raw * 100) / 100));
};
// Prix dégressif : -10 % sur la commande dès 3 bots neufs (les renouvellements ne comptent pas).
const BULK_FROM = 3, BULK_PCT = 10;
const bulkOff = items => {
  const n = items.filter(i => !i.renewSubId).reduce((a, i) => a + i.qty, 0);
  return n >= BULK_FROM ? Math.round(subtotal(items) * BULK_PCT) / 100 : 0;
};
const total = (items, coupon = null) => {
  const base = subtotal(items) - bulkOff(items);
  const c = typeof coupon === 'string' ? resolveCoupon(coupon) : coupon;
  return Math.max(0, Math.round((base - couponDiscount(c, base)) * 100) / 100);
};
const couponLabel = coupon => coupon ? (coupon.type === 'percent' ? `-${Number(coupon.value)}%` : `-${fmt(coupon.value)}`) : '';
const maintenanceInfo = () => data.maintenance?.enabled ? data.maintenance : null;
const maintenanceBanner = () => {
  const m = maintenanceInfo();
  return m ? text(`> ${E.off} **Maintenance en cours :** ${m.message || 'Les achats et renouvellements sont temporairement suspendus.'}`) : null;
};
const priceSummary = (items, coupon) => {
  const full = subtotal(items);
  const bulk = bulkOff(items);
  const base = full - bulk;
  const st = coupon ? couponState(coupon) : null;
  const applied = st?.ok ? st.coupon : null;
  const discount = couponDiscount(applied, base);
  const final = Math.max(0, base - discount);
  const lines = [`**Sous-total :** \`${fmt(full)}\``];
  if (bulk) lines.push(`**-${BULK_PCT} % dès ${BULK_FROM} bots :** \`-${fmt(bulk)}\``);
  else if (items.length) lines.push(`-# -${BULK_PCT} % sur toute la commande dès ${BULK_FROM} bots.`);
  if (applied) lines.push(`**Code promo \`${normalizeCode(coupon)}\` :** \`-${fmt(discount)}\``);
  lines.push(`**Total :** \`${fmt(final)}\``);
  return { base, applied, discount, final, text: lines.join('\n') };
};

function buildCart(items, coupon = null) {
  refreshConfig();
  const empty = items.length === 0;
  const lines = empty
    ? '*Votre panier est vide !*'
    : items.map(i => `- **${i.product}** - ${durLabel(i.months)} : \`${fmt(lineTotal(i))}\`${i.qty > 1 ? ` *(x${i.qty})*` : ''}`).join('\n');
  const summary = empty ? null : text(priceSummary(items, coupon).text);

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

  const busy = !!maintenanceInfo();
  const buttons = row(
    new ButtonBuilder().setCustomId('cart_add').setEmoji(E.add).setStyle(ButtonStyle.Primary).setDisabled(busy),
    new ButtonBuilder().setCustomId('cart_clear').setEmoji(E.trash).setStyle(ButtonStyle.Secondary).setDisabled(empty),
    new ButtonBuilder().setCustomId('cart_minus').setEmoji(E.minus).setStyle(ButtonStyle.Danger).setDisabled(empty),
    new ButtonBuilder().setCustomId('cart_checkout').setEmoji(E.cart).setStyle(ButtonStyle.Success).setDisabled(empty || busy)
  );
  const applied = !!resolveCoupon(coupon);
  const couponButtons = row(
    new ButtonBuilder().setCustomId('cart_coupon:cart').setLabel('Code promo').setEmoji('🏷️').setStyle(ButtonStyle.Secondary).setDisabled(empty),
    ...(applied ? [new ButtonBuilder().setCustomId('cart_coupon_clear:cart').setLabel('Retirer le code').setEmoji('✖️').setStyle(ButtonStyle.Secondary)] : [])
  );
  return [
    text(`## ${E.title} Votre panier`),
    sep(),
    text(lines),
    summary,
    maintenanceBanner(),
    row(select),
    sep(),
    buttons,
    couponButtons
  ].filter(Boolean);
}

const sel = (id, opts) => new StringSelectMenuBuilder().setCustomId(id).setPlaceholder('Fais un choix').addOptions(opts);

function couponModal(source = 'cart') {
  return new ModalBuilder()
    .setCustomId(`cart_coupon_modal:${source}`)
    .setTitle('Code promo')
    .addLabelComponents(
      new LabelBuilder().setLabel('Entrez votre code promo').setTextInputComponent(
        new TextInputBuilder().setCustomId('code').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(2).setMaxLength(32)
      )
    );
}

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

function buildRecap(items, source, coupon = null, note = null) {
  refreshConfig();
  const n = count(items);
  const lines = items.map(i => `- **${i.product}** - ${durLabel(i.months)} : \`x${i.qty}\``).join('\n');
  const summary = priceSummary(items, coupon);
  const select = new StringSelectMenuBuilder()
    .setCustomId(`pay_method:${source}`)
    .setPlaceholder('Sélectionnez un moyen de paiement')
    .setDisabled(!!maintenanceInfo())
    .addOptions(config.paymentMethods.map(m => ({ label: m.label, value: m.id })));
  return [
    text(`## ${E.title} Récapitulatif de votre panier`),
    sep(),
    note ? text(`> ${E.off} ${note}`) : null,
    text(`**${n}** *article${n > 1 ? 's' : ''} pour un total de ${fmt(summary.final)}*\n\n${lines}\n\n${summary.text}`),
    maintenanceBanner(),
    row(select),
    sep(),
    row(
      new ButtonBuilder().setCustomId(`pay_back:${source}`).setLabel('Retour').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`cart_coupon:${source}`).setLabel(summary.applied ? 'Changer le code promo' : 'Code promo').setEmoji('🏷️').setStyle(ButtonStyle.Secondary),
      ...(summary.applied ? [new ButtonBuilder().setCustomId(`cart_coupon_clear:${source}`).setLabel('Retirer le code').setEmoji('✖️').setStyle(ButtonStyle.Secondary)] : [])
    )
  ].filter(Boolean);
}

function buildValidation(order, method) {
  return [
    text(`## ${E.title} Validation de votre panier`),
    sep(),
    text(
      `Pour finaliser votre achat, [veuillez cliquer sur le lien](${method.link}). Vous serez redirigé vers une page de paiement sécurisée.\n\n` +
      `**Référence de commande :** \`${order.id}\`\n` +
      (order.coupon ? `**Code promo :** \`${order.coupon}\` (-\`${fmt(order.discount || 0)}\`)\n` : '') +
      `**Total à payer :** \`${fmt(order.total)}\`\n\n` +
      `**Une fois le paiement effectué :**\n` +
      `- Cliquez sur **J'ai payé**, puis envoyez la capture d'écran de la preuve de paiement en message privé au bot.\n` +
      `- Dès que le paiement est accepté, vous recevez une confirmation en message privé.\n` +
      `- Sinon, vous pourrez retrouver vos bots avec la commande \`/mybots\`.\n\n` +
      `*Pour démarrer un bot personnalisable, [créez un token](${config.tokenGuideUrl}) et enregistrez-le avec* \`/changetoken\``
    ),
    sep(),
    row(
      // Un bouton sans lien fait échouer tout le message.
      ...(/^https?:\/\//.test(method.link || '') ? [new ButtonBuilder().setLabel('Procéder au paiement').setStyle(ButtonStyle.Link).setURL(method.link)] : []),
      ...(/^https?:\/\//.test(config.tutorialUrl || '') ? [new ButtonBuilder().setLabel('Voir le tutoriel').setStyle(ButtonStyle.Link).setURL(config.tutorialUrl)] : []),
      new ButtonBuilder().setCustomId(`order_paid:${order.id}`).setLabel("J'ai payé").setStyle(ButtonStyle.Primary)
    )
  ];
}

function buildRenewPick(userId) {
  const subs = data.subs.filter(s => s.ownerId === userId).sort((a, b) => a.id - b.id).slice(0, 25);
  const busy = !!maintenanceInfo();
  if (!subs.length) return [text('## Renouveler vos bots'), sep(), text("*Vous n'avez aucun bot à renouveler.")];
  const select = new StringSelectMenuBuilder()
    .setCustomId('renew_pick')
    .setPlaceholder('Choisissez le bot à renouveler')
    .setDisabled(busy)
    .addOptions(subs.map(s => ({
      label: `${s.id}) ${s.name ?? 'Non setup'}`.slice(0, 100),
      description: `${s.product}${s.suspended ? ' - suspendu' : ''}${s.expired ? ' - expiré' : ''}`,
      value: String(s.id)
    })));
  return [text('## Renouveler vos bots'), sep(), text('Choisissez le bot à renouveler.'), maintenanceBanner(), row(select)].filter(Boolean);
}

function buildRenewDur(sub, back = 'renew_back') {
  refreshConfig();
  // Seulement les durées qui ont un prix : sinon un renouvellement se proposait à 0 €.
  const gone = runner.retired(sub.product);
  const sold = gone ? [] : config.durations.filter(d => price(sub.product, d.months) > 0);
  if (!sold.length) return [
    text(`## Renouveler le bot n°${sub.id}`), sep(),
    text(gone ? `**${sub.product}** : ${runner.RETIRED}` : `**${sub.product}** n'a pas de prix de renouvellement pour le moment. Ouvre un ticket avec \`/ticket\` et on s'en occupe.`), sep(),
    row(new ButtonBuilder().setCustomId(back).setEmoji(E.back).setStyle(ButtonStyle.Secondary))
  ];
  const select = new StringSelectMenuBuilder()
    .setCustomId(`renew_dur:${sub.id}`)
    .setPlaceholder('Pour combien de temps ?')
    .setDisabled(!!maintenanceInfo())
    .addOptions(sold.map(d => ({ label: d.label, description: fmt(price(sub.product, d.months)), value: String(d.months) })));
  return [
    text(`## Renouveler le bot n°${sub.id}`), sep(),
    text(`**Produit :** ${sub.product}\n**Expire :** <t:${ts(sub.expiresAt)}:R>`),
    maintenanceBanner(),
    row(select), sep(),
    row(new ButtonBuilder().setCustomId(back).setEmoji(E.back).setStyle(ButtonStyle.Secondary))
  ].filter(Boolean);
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
      (o.coupon ? `**Code promo :** \`${o.coupon}\` (-\`${fmt(o.discount || 0)}\`)\n` : '') +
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

// Tarifs montrés sur le site : mêmes bots que /buybot (dossier présent, pas retirés de la vente),
// relus depuis config.js, et seulement les prix renseignés (nombre > 0). Un bot sans aucun prix n'apparaît pas.
function shopCatalog() {
  refreshConfig();
  const durations = (config.durations || []).filter(d => Number.isFinite(Number(d.months)));
  const valid = v => v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;
  const prices = {};
  for (const name of products()) {
    const row = {};
    for (const d of durations) { const v = config.prices?.[name]?.[d.months]; if (valid(v)) row[d.months] = Number(v); }
    if (Object.keys(row).length) prices[name] = row;
  }
  return {
    prices,
    durations: durations.filter(d => Object.values(prices).some(r => r[d.months] !== undefined)).map(d => ({ months: Number(d.months), label: d.label })),
    faq: Array.isArray(config.faq) ? config.faq : []
  };
}

function grantOrder(order) {
  const out = [];
  for (const it of order.items) {
    if (it.renewSubId) {
      const s = data.subs.find(x => x.id === it.renewSubId);
      if (!s) continue;
      s.expiresAt = addMonths(Math.max(Date.now(), s.expiresAt), it.months);
      s.expired = false;
      s.reminded3 = false;
      s.reminded1 = false;
      out.push({ sub: s, renewed: true });
    } else {
      for (let k = 0; k < it.qty; k++) for (const product of isPack(it.product) ? PACKS[it.product].bots : [it.product]) {
        const s = {
          id: data.counter++, orderId: order.id, ownerId: order.userId, product, pack: isPack(it.product) ? it.product : undefined,
          expiresAt: addMonths(Date.now(), it.months), token: null, name: null, appId: null,
          code: genCode(), status: runner.metaOf(product).defaultStatus ?? { type: 'Playing', text: '', presence: 'online' },
          expired: false, createdAt: Date.now()
        };
        data.subs.push(s);
        out.push({ sub: s, renewed: false });
      }
    }
  }
  if (order.coupon) {
    const coupon = coupons()[normalizeCode(order.coupon)];
    if (coupon) coupon.uses = (coupon.uses || 0) + 1;
  }
  save();
  try {
    for (const g of out) require('./botlog').log(g.renewed ? 'renew' : 'create', { sub: g.sub, actor: order.userId, lines: [`Commande \`${order.id}\` · expire <t:${Math.floor(g.sub.expiresAt / 1000)}:R>`] });
  } catch {}
  return out;
}

module.exports = {
  PACKS, isPack, bulkOff, sessions, getS, products, allProducts, isHiddenProduct, price, durLabel, fmt, subtotal, total, count, methodLabel, orderId,
  coupons, normalizeCode, couponState, couponDiscount, couponLabel, couponModal, maintenanceInfo,
  buildCart, addModal, removeModal, buildRecap, buildValidation, buildRenewPick, buildRenewDur, proofView, grantOrder, shopCatalog
};
