// Le style commun de tous les messages (docs/containers.md, partie 8), appliqué juste avant l'envoi par utils/appEmojis.js.
// Il rattrape ce que les bots écrivent encore à l'ancienne : boutons de couleur, « © Glow Bots » partout, titre « Erreur »
// au-dessus d'une seule phrase, aide sur deux lignes, « 1 bot(s) ». Un bloc marqué `__glowBrut` n'est jamais touché.

// Un bloc marqué par son `id` Discord (`globalThis.__glowBrut`, utils/decor.js) : le texte d'un client, laissé tel quel.
const RAW = 77_000_000;
const raw = c => c?.id >= RAW && c.id < RAW + 1_000_000;

// Ces titres ne disent rien de plus que la phrase qui les suit.
const VIDE = /^(erreur|succes|action impossible|impossible|utilisation incorrecte|introuvable|refuse|permission refusee|acces refuse|c'est fait|information|attention)$/;
const MAUVAIS = /^(erreur|action impossible|impossible|utilisation incorrecte|introuvable|refuse|permission refusee|acces refuse)$/;
const plain = s => String(s).replace(/<a?:\w+:\d+>/g, '').replace(/[*_~`]/g, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’‘]/g, "'").trim();
const PIED = /(?:^|\s+[·•|]\s+)©\s*(?:\d{4}\s+)?Glow Bots\s*$/;

// Hors des `codes`, des blocs de code et des liens.
const horsCode = (s, fn) => s.split(/(```[\s\S]*?```|`[^`\n]*`|https?:\/\/\S+|<[^>\s]+>)/).map((x, k) => (k % 2 ? x : fn(x))).join('');
const commande = s => /^(`|<\/)/.test(s);

// « · **`+ban`** » puis « └ **Bannir** » devient « `+ban` Bannir ».
function lignes(text) {
  const out = [];
  let code = false;
  for (const line of text.split('\n')) {
    if ((line.match(/```/g) || []).length % 2) code = !code;
    if (code) { out.push(line); continue; }
    const bas = /^\s*(?:-#\s*)?└\s*(.+)$/.exec(line);
    if (bas) {
      const dit = bas[1].replace(/^\*\*([^*]+)\*\*$/, '$1'), avant = out.at(-1);
      if (avant && commande(avant) && !avant.includes('\u200b')) out[out.length - 1] = `${avant} ${dit}`; else out.push(`-# ${dit}`);
      continue;
    }
    const puce = /^[·•]\s*(.+)$/.exec(line);
    if (!puce) { out.push(line); continue; }
    const nu = puce[1].replace(/^\*\*(`[^`]+`|<\/[^>]+>)\*\*/, '$1');
    out.push(commande(nu) ? nu.replace(/ — /, ' ') : /^(<a?:\w+:\d+>\s*)?\*\*/.test(nu) ? nu : `- ${nu}`);
  }
  return out.join('\n');
}
// « **1** absence(s) active(s) » : le nombre qui précède décide du pluriel.
const pluriels = s => s.replace(/(\d+)(\*\*|`)?((?:\s+[\p{L}’'-]+(?:\(s\))?){1,4})/gu, (all, n, mark = '', rest) => (rest.includes('(s)') ? `${n}${mark}${rest.replace(/\(s\)/g, Number(n) > 1 ? 's' : '')}` : all));

function texte(s) {
  let t = /[·•└]/.test(s) ? lignes(s) : s;
  if (t.includes('__')) t = t.replace(/^(#{1,3} .*?)__([^_\n]+)__/gm, '$1$2'); // un titre est déjà gras : pas souligné en plus
  if (t.includes('(s)')) t = pluriels(t);
  return t.includes("'") ? horsCode(t, x => x.replace(/(\p{L})'(?=\p{L})/gu, '$1’')) : t;
}

const bouton = c => {
  const style = c.style === 1 || c.style === 3 || c.style === 4 ? 2 : c.style, label = typeof c.label === 'string' ? c.label.replace(/(\p{L})'(?=\p{L})/gu, '$1’') : c.label;
  return style === c.style && label === c.label ? c : { ...c, style, ...(label !== undefined && { label }) };
};

const TITRE = /^(#{1,3})\s+(.+)$/;
// Une seule phrase : pas de liste, pas d'info « **Nom :** », elle finit par un point.
const phrase = s => !/\n/.test(s) && /[.!…](\*\*|`)?$/.test(s) && !/^(-|>|#|\d+\.)\s|^\*\*[^*]+:\s?\*\*|^-# /.test(s);

// Des flèches de pages toutes grisées ne servent à rien : une seule page, pas de boutons, ni « Page 1 sur 1 ».
const FLECHE = /^(precedent|suivant|debut|fin|premiere|derniere|(page )?\d+ ?(\/|sur) ?\d+)?$/;
const flechesMortes = c => c?.type === 1 && !raw(c) && c.components?.length > 1 && c.components.every(b => b.type === 2 && !raw(b) && b.disabled && FLECHE.test(plain(b.label || '')));
const sansPage = s => s.replace(/^-# Page 1 (sur|\/) 1$\n?/gm, '').trimEnd();

// Le contenu d'un container. Renvoie { list, mal } ; mal : la réponse était annoncée comme une erreur.
function container(list) {
  let out = list.map(c => (raw(c) ? c : c.type === 10 ? { ...c, content: texte(c.content) } : c.type === 2 ? bouton(c) : c.type === 1 ? { ...c, components: (c.components || []).map(x => (raw(x) || x.type !== 2 ? x : bouton(x))) }
    : c.type === 9 ? { ...c, components: (c.components || []).map(x => (raw(x) || x.type !== 10 ? x : { ...x, content: texte(x.content) })), ...(c.accessory?.type === 2 && !raw(c.accessory) ? { accessory: bouton(c.accessory) } : {}) } : c));
  const head = out.find(c => c.type === 10 || c.type === 9), first = head?.type === 9 ? head.components[0] : head, titre = first && !raw(first) ? TITRE.exec(first.content.split('\n')[0]) : null, dit = titre ? plain(titre[2]) : '';

  // « © Glow Bots » reste sur l'aide et l'accueil d'un bot, nulle part ailleurs.
  if (!/\b(aide|help|glow bots|commandes)\b/.test(dit)) {
    out = out.flatMap(c => {
      if (c.type !== 10 || raw(c) || !c.content.includes('©')) return [c];
      const l = c.content.split('\n'), fin = l.at(-1).replace(/^-#\s*/, '').replace(PIED, '').trim();
      if (!PIED.test(l.at(-1).replace(/^-#\s*/, ''))) return [c];
      const reste = [...l.slice(0, -1), ...(fin ? [`-# ${fin}`] : [])].join('\n').trim();
      return reste ? [{ ...c, content: reste }] : [];
    });
  }

  if (out.some(flechesMortes)) out = out.filter(c => !flechesMortes(c));
  out = out.flatMap(c => { if (c.type !== 10 || raw(c) || !/^-# Page 1 (sur|\/) 1$/m.test(c.content)) return [c]; const t = sansPage(c.content); return t ? [{ ...c, content: t }] : []; });

  let mal = false;
  if (titre && first === head && out[0] === head) {
    const textes = out.filter(c => c.type !== 14), suite = head.content.split('\n').slice(1).join('\n').trim();
    const next = suite ? null : textes[1], corps = suite || (next?.type === 10 && !raw(next) ? next.content : '');
    const seul = textes.length === (suite ? 1 : 2);
    if (corps && (VIDE.test(dit) || (seul && phrase(corps)))) {
      mal = MAUVAIS.test(dit);
      out = suite ? [{ ...head, content: suite }, ...out.slice(1)] : out.slice(1);
    }
  }
  // Un trait ne commence rien, ne finit rien, et ne se répète pas.
  out = out.filter((c, k, all) => c.type !== 14 || (k > 0 && all.slice(k + 1).some(x => x.type !== 14) && all[k - 1].type !== 14));
  while (out[0]?.type === 14) out = out.slice(1);
  return { list: out, mal };
}

// Les composants d'un message. Renvoie { components, mal }.
function apply(components) {
  let mal = false;
  const utiles = components.filter(c => !flechesMortes(c));
  const made = (utiles.length ? utiles : components).map(c => {
    if (!c || raw(c)) return c;
    if (c.type === 17 && c.components?.length) {
      const r = container(c.components);
      mal ||= r.mal;
      return r.list.length ? { ...c, components: r.list } : c;
    }
    return c.type === 10 || c.type === 1 || c.type === 9 ? container([c]).list[0] || c : c;
  });
  return { components: made, mal };
}

module.exports = { apply, texte, raw, RAW };
