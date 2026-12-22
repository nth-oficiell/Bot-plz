// Detection des reponses Discord qui signalent un bot emetteur comme spam
// ou qui bloquent ses envois (compte restreint, token revoque, Cloudflare).
// Fonctions pures : testables hors ligne.

// Codes d'erreur JSON Discord : le bot est signale/restreint, il ne doit plus envoyer.
const SPAM_CODES = new Map([
  [20026, 'quarantaine anti-spam Discord : vérifie le compte (accès limité)'],
  [20013, 'compte désactivé par Discord'],
  [40002, 'compte à vérifier (restriction spam)'],
  [40001, 'token invalide ou compte désactivé'],
  [50014, 'token invalide ou compte désactivé'],
  [40333, 'requêtes bloquées par Cloudflare'],
]);

// Limites temporaires liees au spam : pause + ralentissement, pas de blocage permanent.
const THROTTLE_CODES = new Map([
  [40003, 'ouverture de MP trop rapide (limite temporaire)'],
  [40004, 'envoi temporairement désactivé par Discord'],
]);

// Erreurs propres au destinataire ou a la requete : le bot n'est pas en cause.
const TARGET_CODES = new Set([40007, 50007, 50278, 50013, 10013, 10003, 50035, 50001, 40005, 50006, 40060]);

const TEXT_SIGNALS = [
  [/cloudflare is blocking|internal network error/i, 'requêtes bloquées par Cloudflare'],
  [/captcha/i, 'captcha demandé (restriction spam)'],
  [/flagged (?:as|for) spam|signalé comme spam|spam detection/i, 'compte signalé comme spam par Discord'],
  [/quarantined|flagged by our anti-spam/i, 'quarantaine anti-spam Discord : vérifie le compte (accès limité)'],
  [/(?:account|token|application)\b[^.\n]{0,80}\b(?:suspended|disabled|terminated|revoked|invalid)/i, 'token invalide ou compte désactivé'],
  [/invalid token|tokeninvalid/i, 'token invalide ou compte désactivé'],
];

function fieldsOf(err) {
  const raw = err?.rawError && typeof err.rawError === 'object' ? err.rawError : {};
  const code = Number(err?.code ?? raw.code ?? 0) || 0;
  const status = Number(err?.status ?? raw.httpStatus ?? 0) || 0;
  const text = [err?.message, raw.message, err?.name].filter(Boolean).map(String).join(' ');
  return { raw, code, status, text };
}

// Retourne { code, reason } si l'erreur indique un bot signale ou restreint durablement, sinon null.
function signal(err) {
  if (!err || typeof err !== 'object') return null;
  const { code, status, text } = fieldsOf(err);

  // Limite de debit classique (429) : ce n'est pas un signalement spam.
  if (status === 429 || code === 429) return null;
  // Limites temporaires (40003/40004) : traitees par throttle(), pas ici.
  if (THROTTLE_CODES.has(code)) return null;
  // Erreurs liees au destinataire (MP fermes, bot bloque, serveur...) : le bot reste utilisable.
  if (TARGET_CODES.has(code) || /Cannot send messages to this user/i.test(text)) return null;

  if (status === 401 || code === 401) return { code: code || 401, reason: 'token invalide ou compte désactivé' };
  if (SPAM_CODES.has(code)) return { code, reason: SPAM_CODES.get(code) };
  for (const [re, reason] of TEXT_SIGNALS) if (re.test(text)) return { code: code || status || null, reason };
  if (status === 403 && /cloudflare|just a moment|attention required|you have been blocked|access denied/i.test(text)) {
    return { code: code || status, reason: 'requêtes bloquées par Cloudflare' };
  }
  return null;
}

// Retourne { code, reason } si Discord limite temporairement ce bot (ouverture de MP trop rapide, envoi desactive).
function throttle(err) {
  if (!err || typeof err !== 'object') return null;
  const { code, text } = fieldsOf(err);
  if (code === 40003 || /opening direct messages too fast/i.test(text)) return { code: 40003, reason: THROTTLE_CODES.get(40003) };
  if (code === 40004 || /send messages has been temporarily disabled/i.test(text)) return { code: 40004, reason: THROTTLE_CODES.get(40004) };
  // RateLimitError de discord.js sur l'ouverture de MP : limitation spam de Discord (sans code JSON).
  const route = String(err.route || '');
  if (String(err.name || '').startsWith('RateLimitError') && route === '/users/@me/channels') {
    return { code: 40003, reason: THROTTLE_CODES.get(40003) };
  }
  return null;
}

module.exports = { SPAM_CODES, THROTTLE_CODES, TARGET_CODES, TEXT_SIGNALS, signal, throttle };
