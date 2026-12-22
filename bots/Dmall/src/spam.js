// Detection des reponses Discord qui signalent un bot emetteur comme spam
// ou qui bloquent ses envois (compte restreint, token revoque, Cloudflare).
// Fonction pure : testable hors ligne.

// Codes d'erreur JSON Discord : le bot ne doit plus envoyer.
const SPAM_CODES = new Map([
  [40002, 'compte à vérifier (restriction spam)'],
  [40003, 'ouverture de MP trop rapide (restriction spam)'],
  [40004, 'envoi temporairement désactivé par Discord'],
  [40001, 'token invalide ou compte désactivé'],
  [50014, 'token invalide ou compte désactivé'],
  [40333, 'requêtes bloquées par Cloudflare'],
]);

// Erreurs propres au destinataire ou a la requete : le bot n'est pas en cause.
const TARGET_CODES = new Set([40007, 50007, 50278, 50013, 10013, 10003, 50035, 50001, 40005, 50006, 40060]);

const TEXT_SIGNALS = [
  [/opening direct messages too fast/i, 'ouverture de MP trop rapide (restriction spam)'],
  [/send messages has been temporarily disabled/i, 'envoi temporairement désactivé par Discord'],
  [/verify your account in order to perform/i, 'compte à vérifier (restriction spam)'],
  [/cloudflare is blocking|internal network error/i, 'requêtes bloquées par Cloudflare'],
  [/captcha/i, 'captcha demandé (restriction spam)'],
  [/flagged (?:as|for) spam|signalé comme spam|spam detection/i, 'compte signalé comme spam par Discord'],
  [/(?:account|token|application)\b[^.\n]{0,80}\b(?:suspended|disabled|terminated|revoked|invalid)/i, 'token invalide ou compte désactivé'],
  [/invalid token|tokeninvalid/i, 'token invalide ou compte désactivé'],
];

function textOf(err) {
  const raw = err?.rawError && typeof err.rawError === 'object' ? err.rawError : {};
  return [err?.message, raw.message, err?.name].filter(Boolean).map(String).join(' ');
}

// Retourne { code, reason } si l'erreur indique un bot signale ou restreint, sinon null.
function signal(err) {
  if (!err || typeof err !== 'object') return null;
  const raw = err.rawError && typeof err.rawError === 'object' ? err.rawError : {};
  const code = Number(err.code ?? raw.code ?? 0) || 0;
  const status = Number(err.status ?? raw.httpStatus ?? 0) || 0;
  const text = textOf(err);

  // Limite de debit classique (429) : ce n'est pas un signalement spam.
  if (status === 429 || code === 429) return null;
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

module.exports = { SPAM_CODES, TARGET_CODES, TEXT_SIGNALS, signal };
