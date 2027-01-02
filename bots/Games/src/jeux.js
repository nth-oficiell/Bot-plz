// Les mini-jeux : leur contenu (assets/*.json), le tirage d'une question et ses indices.
const store = require('./store');
const { norm, words } = require('./reponses');

const load = name => require(`../assets/${name}.json`);
const GAMES = {
  lettres: { name: 'Lettres mélangées', level: 2, consigne: 'Remets les lettres dans l’ordre !' },
  phrase: { name: 'Phrase à recopier', level: 2, consigne: 'Recopie la phrase le plus vite possible !' },
  envers: { name: 'Mot à l’envers', level: 1, consigne: 'Écris ce mot à l’endroit !' },
  trous: { name: 'Mot à trous', level: 2, consigne: 'Retrouve le mot complet !' },
  capitales: { name: 'Capitales', level: 2 },
  drapeaux: { name: 'Drapeaux', level: 1 },
  culture: { name: 'Culture générale', level: 2 },
  calcul: { name: 'Calcul mental', level: 1 },
  films: { name: 'Film à deviner', level: 2 },
  jeuxvideo: { name: 'Jeu vidéo à deviner', level: 2 },
  objets: { name: 'Objet à deviner', level: 1 },
};
const LEVELS = ['', 'Facile', 'Moyen', 'Difficile'];
const name = id => (id === 'perso' ? 'Question du serveur' : GAMES[id]?.name || id);

const rnd = n => Math.floor(api.hasard() * n);
const plain = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
const sorted = s => [...norm(s)].sort().join('');
const flag = iso => String.fromCodePoint(...[...iso].map(c => 0x1f1a5 + c.charCodeAt(0)));

// ---------- Les indices ----------
const isLetter = c => /[\p{L}\p{N}]/u.test(c);
// La réponse avec des trous : la première lettre, puis une sur `every`. Il reste toujours au moins un trou.
function mask(answer, every) {
  let n = -1;
  const out = [...answer].map(c => {
    if (!isLetter(c)) return c === ' ' ? ' ' : c;
    n++;
    return n === 0 || (every && n % every === 0) ? c.toUpperCase() : '_';
  });
  if (!out.includes('_')) { for (let i = out.length - 1; i >= 0; i--) if (isLetter(out[i])) { out[i] = '_'; break; } }
  return out.map(c => (c === ' ' ? '  ' : c)).join(' ');
}
function letterHints(answer) {
  const letters = [...answer].filter(isLetter);
  if (/^\d+$/.test(answer)) return answer.length > 1 ? [`La réponse est un nombre à ${answer.length} chiffres.`, `Il commence par ${answer[0]}.`] : ['La réponse tient en un seul chiffre.'];
  if (letters.length < 2) return ['La réponse tient en un seul caractère.'];
  if (letters.length === 2) return ['La réponse fait 2 lettres.', `Elle commence par « ${letters[0].toUpperCase()} ».`];
  return [`La réponse fait ${letters.length} lettres et commence par « ${letters[0].toUpperCase()} ».`, `Elle ressemble à ceci : \`${mask(answer, 2)}\``];
}

// ---------- Fabriquer une question ----------
const short = (jeu, texte, r, alias = [], indices, others) => ({
  jeu, texte, r, indices: indices?.filter(Boolean).length ? indices.filter(Boolean) : letterHints(r), accept: [...new Set([r, ...alias].map(norm).filter(Boolean))], others,
});
const known = new Map(); // jeu -> toutes les réponses du jeu, pour ne pas prendre l'une pour une faute de frappe d'une autre
function answers(jeu, list, of) {
  if (!known.has(jeu)) known.set(jeu, new Set(list.map(x => norm(of(x)))));
  return known.get(jeu);
}
const alias = s => String(s || '').split(';').filter(Boolean);

function shuffled(word) {
  const a = [...plain(word)];
  for (let essai = 0; essai < 20; essai++) {
    for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    if (a.join('') !== plain(word)) return a.join('');
  }
  return [...plain(word)].reverse().join('');
}
// Environ la moitié des lettres sont cachées, jamais la première.
function holes(word) {
  const a = [...plain(word)], at = a.map((_, i) => i).slice(1), hidden = new Set();
  while (hidden.size < Math.max(2, Math.round(a.length * 0.45))) hidden.add(at.splice(rnd(at.length), 1)[0]);
  return a.map((c, i) => (hidden.has(i) ? '_' : c)).join(' ');
}
const fits = (pattern, word) => { const p = pattern.split(' '), w = [...plain(word)]; return p.length === w.length && p.every((c, i) => c === '_' || c === w[i]); };

function wordGame(jeu, word) {
  const first = plain(word)[0], letters = plain(word).length;
  const q = { jeu, r: word, accept: [norm(word)], strict: jeu === 'lettres', indices: [`Le mot commence par « ${first} » et fait ${letters} lettres.`, `Il ressemble à ceci : \`${mask(plain(word), 2)}\``] };
  if (jeu === 'lettres') {
    q.mot = shuffled(word);
    q.accept = [...new Set(load('mots').filter(w => sorted(w) === sorted(word)).map(norm))];
  } else if (jeu === 'envers') q.mot = [...plain(word)].reverse().join('');
  else {
    q.mot = holes(word);
    q.accept = [...new Set(load('mots').filter(w => fits(q.mot, w)).map(norm))];
    q.indices = [`Il s’agit d’un mot de ${letters} lettres.`, `Le premier trou cache la lettre « ${plain(word)[q.mot.split(' ').indexOf('_')]} ».`];
  }
  return q;
}
function calcul(level) {
  const n = (a, b) => a + rnd(b - a + 1);
  let texte, r;
  if (level === 1) { const a = n(12, 60), b = n(3, 40), plus = rnd(2) || a < b; texte = `${a} ${plus ? '+' : '−'} ${b}`; r = plus ? a + b : a - b; }
  else if (level === 2) { const a = n(3, 12), b = n(3, 12), c = n(5, 50); texte = `${a} × ${b} + ${c}`; r = a * b + c; }
  else { const a = n(8, 19), b = n(6, 14), c = n(3, 7), d = n(3, 7); texte = `${a} × ${b} − ${c} × ${d}`; r = a * b - c * d; }
  const low = Math.max(0, r - 1 - rnd(6));
  return { jeu: 'calcul', texte: `Combien font **${texte}** ?`, r: String(r), accept: [String(r)], strict: true, indices: [`Le résultat est compris entre ${low} et ${low + 10}.`, `C’est un nombre ${r % 2 ? 'impair' : 'pair'}.`] };
}
const BUILD = {
  lettres: w => wordGame('lettres', w),
  envers: w => wordGame('envers', w),
  trous: w => wordGame('trous', w),
  phrase: s => ({ jeu: 'phrase', r: s, mot: s, accept: [words(s)], phrase: true, indices: [] }),
  capitales: ([de, cap, other]) => short('capitales', `Quelle est la capitale ${de} ?`, cap, alias(other), null, answers('capitales', load('capitales'), x => x[1])),
  drapeaux: ([iso, pays, other]) => ({ ...short('drapeaux', 'À quel pays appartient ce drapeau ?', pays, alias(other), null, answers('drapeaux', load('drapeaux'), x => x[1])), flag: flag(iso) }),
  culture: ([question, r, other]) => short('culture', question, r, alias(other)),
  films: ([question, r, other, i1, i2]) => short('films', question, r, alias(other), [i1, i2]),
  jeuxvideo: ([question, r, other, i1, i2]) => short('jeuxvideo', question, r, alias(other), [i1, i2]),
  objets: ([question, r, other, i1, i2]) => short('objets', question, r, alias(other), [i1, i2]),
};
const SOURCE = { lettres: 'mots', envers: 'mots', trous: 'mots', phrase: 'phrases' };
const listOf = jeu => {
  const list = load(SOURCE[jeu] || jeu);
  // Un mot qui se lit pareil dans les deux sens ne fait pas une question.
  return jeu === 'envers' ? list.filter(w => plain(w) !== [...plain(w)].reverse().join('')) : list;
};

// ---------- Pas deux fois la même avant d'avoir fait le tour ----------
const tours = store.open('tours.json');
function unseen(gid, jeu, size) {
  const g = tours.get(gid);
  let seen = String(g[jeu] || '').padEnd(size, '0').slice(0, size);
  if (!seen.includes('0')) seen = '0'.repeat(size);
  const free = [...seen].flatMap((c, i) => (c === '0' ? [i] : [])), n = free[rnd(free.length)];
  g[jeu] = `${seen.slice(0, n)}1${seen.slice(n + 1)}`;
  tours.save();
  return n;
}
function custom(gid, list) {
  const g = tours.get(gid);
  let seen = (Array.isArray(g.perso) ? g.perso : []).filter(id => list.some(x => x.id === id));
  if (seen.length >= list.length) seen = [];
  const free = list.filter(x => !seen.includes(x.id)), x = free[rnd(free.length)];
  g.perso = [...seen, x.id];
  tours.save();
  return { ...short('perso', x.q, x.r, x.a, [x.i1, x.i2]), texte: x.q, perso: true };
}

// ---------- Le tirage ----------
// Les jeux qu'on peut lancer sur ce serveur. `g` : ses réglages ; `mine` : ses questions.
function enabled(g, mine) {
  const ids = g.source === 'miennes' ? [] : Object.keys(GAMES).filter(id => g[`j_${id}`]);
  return g.source !== 'bot' && mine.length ? [...ids, 'perso'] : ids;
}
function draw(gid, g, mine, wanted) {
  const ids = enabled(g, mine);
  // Un jeu demandé par l'équipe se joue même s'il est coupé pour les parties automatiques.
  const jeu = wanted ? (wanted === 'perso' ? (mine.length ? 'perso' : null) : GAMES[wanted] ? wanted : null) : ids[rnd(ids.length)];
  if (!jeu) return null;
  const level = Number(g[`n_${jeu}`]) || GAMES[jeu]?.level || 2;
  let q;
  if (jeu === 'perso') q = custom(gid, mine);
  else if (jeu === 'calcul') q = calcul(level);
  else { const list = listOf(jeu); q = BUILD[jeu](list[unseen(gid, jeu, list.length)]); }
  return { ...q, level, consigne: GAMES[jeu]?.consigne };
}

const api = { GAMES, LEVELS, name, draw, enabled, mask, letterHints, listOf, BUILD, calcul, fits, plain, hasard: Math.random };
module.exports = api;
