// Prix de base du jeu (bâtiments, objets, minerais, drogue, teams), modifiables depuis le site.
// Les valeurs d'origine viennent de shop.json ; seules les valeurs changées sont gardées dans db.base.
const { shop } = require('./ui');

const ORIGIN = structuredClone(shop);
const read = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);

function write(key, value) {
  const parts = key.split('.');
  const last = parts.pop();
  const o = read(shop, parts.join('.')) || shop;
  if (typeof o[last] === 'number') o[last] = value;
}

function apply(base) {
  for (const [key, value] of Object.entries(base || {})) {
    if (typeof read(ORIGIN, key) === 'number' && Number.isFinite(value)) write(key, value);
  }
}

module.exports = { apply, get: key => read(shop, key), origin: key => read(ORIGIN, key) };
