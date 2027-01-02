const { shop, rand, nf } = require('./ui');

function account(client, gid, id) {
  const a = (client.db.users[`${gid}-${id}`] ??= { wallet: Number(client.db.money?.[gid]?.start) || 0, bank: 0, daily: 0, work: 0 });
  a.rep ??= 0;
  a.bats ??= [];
  a.entrepot ??= 0;
  a.minerais ??= {};
  a.wagon ??= 0;
  a.drugs ??= 0;
  return a;
}
const save = client => client.saveDB?.();

// Argent produit par les bâtiments, calculé à la demande (aucun timer)
function produce(a) {
  const cycle = shop.cycleMinutes * 60000;
  const gain = a.bats.reduce((t, n) => t + (shop.batiments[n]?.gain ?? 0), 0);
  if (!gain) { a.lastProd = Date.now(); return; }
  a.lastProd ??= Date.now();
  const n = Math.floor((Date.now() - a.lastProd) / cycle);
  if (n > 0) {
    a.entrepot = Math.min(shop.entrepotMax, a.entrepot + n * gain);
    a.lastProd += n * cycle;
  }
}

// Cours de la drogue : change toutes les heures, identique pour tout le monde
function drugPrice() {
  const h = Math.floor(Date.now() / 3600000);
  const { prixMin, prixMax } = shop.drogue;
  return prixMin + ((h * 2654435761) >>> 0) % (prixMax - prixMin + 1);
}

// Mises bloquées pendant une partie : remboursées si le bot redémarre en plein jeu
const playing = new Set();
const recovered = new WeakSet();
function recover(client) {
  if (recovered.has(client)) return;
  recovered.add(client);
  for (const bet of Object.values(client.db.escrow ?? {})) {
    for (const id of bet.ids) account(client, bet.gid, id).wallet += bet.amount;
    if (bet.item) (account(client, bet.gid, bet.ids[0]).items ??= []).push(bet.item); // objet d'une enchère coupée
  }
  client.db.escrow = {};
  save(client);
}
function lock(client, gid, ids, amount) {
  if (ids.some(id => playing.has(`${gid}-${id}`))) return { error: 'Une partie est déjà en cours pour un des joueurs.' };
  if (ids.some(id => account(client, gid, id).wallet < amount)) return { error: `Chaque joueur doit avoir **${nf(amount)}** coins dans son portefeuille.` };
  const key = `${Date.now()}-${rand(1000, 9999)}`;
  for (const id of ids) { account(client, gid, id).wallet -= amount; playing.add(`${gid}-${id}`); }
  (client.db.escrow ??= {})[key] = { gid, ids, amount };
  save(client);
  // pay : { idJoueur: montant à lui verser }. Appelable une seule fois.
  const settle = pay => {
    if (!client.db.escrow[key]) return;
    delete client.db.escrow[key];
    for (const id of ids) playing.delete(`${gid}-${id}`);
    for (const [id, n] of Object.entries(pay)) account(client, gid, id).wallet += Math.floor(n);
    save(client);
  };
  return { settle };
}

module.exports = { account, save, produce, drugPrice, lock, recover };
