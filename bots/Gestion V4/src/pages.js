// Les longues listes : 15 lignes par page, « Page 1 sur 3 » en gris, boutons « Précédent » et « Suivant ».
const { btn, buttons, fiche, note, quiet } = require('./kit');

function tranche(list, page, per = 15) {
  const n = Math.max(1, Math.ceil(list.length / per)), p = Math.min(Math.max(0, Number(page) || 0), n - 1);
  return { p, n, list: list.slice(p * per, (p + 1) * per) };
}
// id(page) : le customId du bouton qui mène à cette page.
const nav = (id, { p, n }) => (n > 1 ? buttons(btn(id(p - 1), 'Précédent', p <= 0), btn(id(p + 1), 'Suivant', p >= n - 1)) : null);
const numero = ({ p, n }) => (n > 1 ? `-# Page ${p + 1} sur ${n}` : '');

// Les listes déjà affichées, gardées le temps de tourner leurs pages (les 100 dernières).
const ouvertes = new Map();
let suite = 0;
function page(cle, n) {
  const { title, lignes, vide, uid, per } = ouvertes.get(cle), t = tranche(lignes, n, per);
  return fiche({ title, parts: [[t.list.join('\n') || vide, numero(t)].filter(Boolean).join('\n')], rows: [nav(p => `lst:${uid}:${cle}:${p}`, t)] });
}
function liste(ctx, title, lignes, vide = '*aucun*', per = 15) {
  const cle = `${Date.now().toString(36)}${suite++}`;
  ouvertes.set(cle, { title, lignes, vide, per, uid: ctx.author.id });
  if (ouvertes.size > 100) ouvertes.delete(ouvertes.keys().next().value);
  return ctx.channel.send(page(cle, 0));
}
function onInteraction(i) {
  const [, uid, cle, n] = i.customId.split(':');
  if (i.user.id !== uid) return i.reply(quiet(note('Ce menu ne t’appartient pas.')));
  if (!ouvertes.has(cle)) return i.reply(quiet(note('Cette liste a expiré, relance la commande.')));
  return i.update(page(cle, n));
}

module.exports = { tranche, nav, numero, liste, onInteraction };
