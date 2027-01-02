// Redémarrage demandé par /sync. Le code vient d'être téléchargé : le nouveau processus n'a pas à revérifier GitHub,
// et il complète le message de /sync quand les bots sont revenus.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'relance.json');
const FRESH = 2 * 60 * 1000;
let job = null;

// Juste avant l'arrêt. `message` : la réponse de /sync, `lines` : son texte sans la dernière ligne.
function plan({ commitSha, message, lines }) {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ at: Date.now(), commitSha, channelId: message?.channelId || null, messageId: message?.id || null, lines }));
  } catch (e) { console.warn('[relance]', e.message); }
}

// Au démarrage : lu une seule fois, puis effacé. Renvoie null si le redémarrage ne vient pas de /sync.
function take() {
  try {
    const found = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    fs.unlinkSync(FILE);
    const age = Date.now() - found.at;
    if (age >= 0 && age < FRESH) job = found;
  } catch {}
  return job;
}

// Tous les bots ont fini de démarrer : le message de /sync le dit.
// `more` : une ligne de plus, ou sa promesse (l'annonce postée dans le salon des mises à jour).
async function finish(client, { ok, total }, more = '') {
  const j = job;
  job = null;
  if (!j?.messageId || !j.channelId) return;
  const { text, sep, v2 } = require('./ui');
  const sec = ((Date.now() - j.at) / 1000).toFixed(1).replace('.', ',');
  const end = `Manager redémarré en ${sec} s : ${ok} bot${ok > 1 ? 's' : ''} en ligne sur ${total}.${ok < total ? ' Les autres sont expliqués dans `/errors`.' : ''}`;
  const extra = await more;
  const { components, flags } = v2([text('## Synchronisation GitHub'), sep(), text(`${j.lines}${extra ? `\n${extra}` : ''}\n\n-# ${end}`)]);
  const { Routes } = require('discord.js');
  await client.rest.patch(Routes.channelMessage(j.channelId, j.messageId), { body: { components: components.map(c => c.toJSON()), flags, allowed_mentions: { parse: [] } } });
}

module.exports = { plan, take, finish, FILE };
