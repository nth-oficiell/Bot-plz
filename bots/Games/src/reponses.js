// Comparer ce qu'un membre écrit à la réponse attendue.
const words = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// Sans accents, majuscules, ponctuation, espaces ni article de début.
const norm = s => words(s).replace(/^(?:de la|de l|le|la|les|l|un|une|des|du|the) (?=.)/, '').replace(/ /g, '');

// Une seule faute : une lettre en trop, en moins, changée, ou deux lettres inversées.
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}
// q : { accept: [réponses normalisées], phrase: les mots exacts, strict: sans faute, others: les réponses d'autres questions }
function right(q, text, tolerance) {
  if (!text || text.length > 300) return false;
  if (q.phrase) return words(text) === q.accept[0];
  const t = norm(text);
  if (!t) return false;
  if (q.accept.includes(t)) return true;
  // « Gambie » n'est pas une faute de frappe pour « Zambie » ; un nombre doit être exact.
  if (!tolerance || q.strict || q.others?.has(t)) return false;
  return q.accept.some(a => a.length >= 6 && !/\d/.test(a) && near(t, a));
}

module.exports = { words, norm, near, right };
