// Les questions ajoutées par le serveur : gardées dans data/questions.json, réglées avec la commande ou sur le site.
const store = require('./store').open('questions.json', () => ({ n: 0, list: [] }));
const { norm } = require('./reponses');

const MAX = 300, LIMITS = { q: 200, r: 100, a: 200, i1: 200, i2: 200 };
const list = gid => store.get(gid).list;
const cut = (s, n) => String(s ?? '').trim().slice(0, n);
const others = s => [...new Set(String(s ?? '').split(/[;\n]/).map(x => x.trim()).filter(Boolean))].slice(0, 10);

// Les autres réponses en une seule ligne, jamais plus longue que le champ du formulaire ou du site.
const line = a => { const s = a.join(' ; '); return s.length > LIMITS.a ? a.join(';') : s; };

// Une question propre, ou la phrase qui dit pourquoi elle ne va pas. `raw` : { q, r, a, i1, i2 }, `a` séparées par « ; ».
function read(raw) {
  const x = { q: cut(raw.q, LIMITS.q), r: cut(raw.r, LIMITS.r), a: others(cut(raw.a, LIMITS.a)), i1: cut(raw.i1, LIMITS.i1), i2: cut(raw.i2, LIMITS.i2) };
  if (!x.q || !x.r) return { error: 'Il faut au moins la question et la réponse.' };
  if (!norm(x.r)) return { error: 'La réponse doit contenir des lettres ou des chiffres.' };
  if ([x.i1, x.i2].some(h => h && ` ${norm(h)} `.includes(norm(x.r)) && norm(x.r).length > 2)) return { error: 'Un indice ne doit pas contenir la réponse.' };
  return { x };
}
// Ajoute (id absent) ou modifie. Renvoie une phrase si ça n'a pas marché.
function save(gid, raw, id) {
  const g = store.get(gid), { x, error } = read(raw);
  if (error) return error;
  const at = g.list.findIndex(q => q.id === id);
  if (id && at < 0) return 'Cette question n’existe plus.';
  if (!id && g.list.length >= MAX) return `${MAX} questions au maximum. Supprime-en une d’abord.`;
  if (at >= 0) g.list[at] = { id, ...x }; else g.list.push({ id: String(++g.n), ...x });
  store.save();
  return null;
}
function remove(gid, id) { const g = store.get(gid); g.list = g.list.filter(q => q.id !== id); store.save(); }
// Toute la liste d'un coup (le site). Rien n'est changé si une question est refusée.
function replace(gid, rows) {
  const g = store.get(gid);
  if (rows.length > MAX) return `${MAX} questions au maximum.`;
  const out = [];
  for (const [n, raw] of rows.entries()) {
    const { x, error } = read(raw);
    if (error) return `Question ${n + 1} : ${error}`;
    const old = g.list.find(q => q.id === raw._id && !out.some(o => o.id === raw._id));
    out.push({ id: old ? old.id : String(++g.n), ...x });
  }
  g.list = out;
  store.save();
  return null;
}

// ---------- Le site ----------
const field = (key, label, type, required) => ({ key, label, type, maxLength: LIMITS[key], value: '', ...(required ? { required: true } : {}) });
const siteSection = gid => ({
  id: 'questions', title: 'Mes questions', desc: 'Les questions ajoutées par le serveur.',
  fields: [{
    key: 'questions', label: 'Questions', type: 'list', maxItems: MAX, itemLabel: 'Question', addLabel: 'Ajouter une question',
    fields: [
      field('q', 'Question', 'text', true), field('r', 'Réponse', 'text', true), { ...field('a', 'Autres réponses acceptées', 'text'), hint: 'Séparées par un point-virgule.' },
      field('i1', 'Indice 1', 'text'), field('i2', 'Indice 2', 'text'),
    ],
    value: list(gid).map(x => ({ _id: x.id, q: x.q, r: x.r, a: line(x.a), i1: x.i1, i2: x.i2 })),
  }],
});

module.exports = { MAX, LIMITS, list, line, save, remove, replace, siteSection };
