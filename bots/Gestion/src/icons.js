// Ajoute un emoji devant un titre. appEmojis le remplace ensuite par l'emoji perso correspondant.
const RULES = [
  [/giveaway/i, '🎁'],
  [/modmail/i, '📨'],
  [/ticket/i, '🎫'],
  [/vocal|vocaux/i, '🎙️'],
  [/notation|notes?\b|niveau/i, '🏆'],
  [/sécurité|antiraid|punition|honeypot|whitelist|prison|bloqu|ghostping/i, '⛔'],
  [/aide|commande|liste|variables|logs?\b|mis à jour/i, '📋'],
  [/arrivée|avatar|bannière|profile|membre/i, '👤'],
  [/param|configuration|settings|panel|gestion|modifier/i, '⚙️'],
];

module.exports = function icon(title) {
  const text = String(title);
  if (/^\s*(\p{Extended_Pictographic}|<a?:)/u.test(text)) return text;
  const rule = RULES.find(([re]) => re.test(text));
  return `${rule ? rule[1] : '✨'} ${text}`;
};
