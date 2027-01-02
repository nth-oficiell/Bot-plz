// Les longues listes : 15 lignes par page, « Page 1 sur 3 » en gris, boutons « Précédent » et « Suivant ».
const { btn, buttons } = require('./kit');

function tranche(list, page, per = 15) {
  const n = Math.max(1, Math.ceil(list.length / per)), p = Math.min(Math.max(0, Number(page) || 0), n - 1);
  return { p, n, list: list.slice(p * per, (p + 1) * per) };
}
// id(page) : le customId du bouton qui mène à cette page.
const nav = (id, { p, n }) => (n > 1 ? buttons(btn(id(p - 1), 'Précédent', p <= 0), btn(id(p + 1), 'Suivant', p >= n - 1)) : null);
const numero = ({ p, n }) => (n > 1 ? `-# Page ${p + 1} sur ${n}` : '');

module.exports = { tranche, nav, numero };
