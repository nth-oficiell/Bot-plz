// Commandes en attente : relance le client qui n'a pas payé, annule les commandes oubliées et rappelle à l'équipe
// les preuves de paiement à valider.
const { data, save } = require('./db');
const { text, sep, v2, fit } = require('./ui');
const config = require('../config');

const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const REMIND = DAY;          // une relance au client, un jour après
const FORGET = 10 * DAY;     // commande annulée
const PROOF = 12 * HOUR;     // preuve qui attend l'équipe
const unpaid = o => o.status === 'awaiting_payment' || o.status === 'awaiting_proof';

async function dm(client, id, title, body) {
  try {
    const u = client.users.cache.get(id) ?? await client.users.fetch(id);
    await u.send({ ...v2([text(title), sep(), text(body)]), allowedMentions: { parse: [] } });
  } catch {} // messages privés fermés
}

async function tick(client, now = Date.now()) {
  const { fmt } = require('./shop');
  const age = o => now - (o.createdAt || 0);
  let dirty = false;
  for (const o of data.orders || []) {
    if (!unpaid(o)) continue;
    if (age(o) > FORGET) {
      o.status = 'abandoned';
      o.abandonedAt = now;
      dirty = true;
      // Une vieille commande d'avant cette règle est rangée sans déranger le client.
      if (age(o) < FORGET + 2 * DAY) await dm(client, o.userId, '## Commande annulée', `La commande \`${o.id}\` (${fmt(o.total)}) n'a pas été payée, elle est annulée. Rien ne t'est demandé.\n\n**Tu avais payé ?** Envoie ta capture d'écran ici, en message privé : la commande repart toute seule.`);
    } else if (!o.reminded && age(o) > REMIND) {
      o.reminded = true;
      dirty = true;
      if (age(o) < REMIND + DAY) await dm(client, o.userId, '## Ta commande t’attend', `La commande \`${o.id}\` (${fmt(o.total)}) n'est pas encore payée.\n\n- **Déjà payée ?** Envoie la capture d'écran de ton paiement ici, en message privé.\n- **Plus envie ?** Ne fais rien, elle s'annule toute seule.\n- **Un souci ?** Ouvre un ticket avec \`/ticket\`.`);
    }
  }
  const late = (data.orders || []).filter(o => o.status === 'proof_sent' && now - (o.proofAt || o.createdAt || 0) > PROOF && now - (o.staffAt || 0) > DAY && (o.staffCount || 0) < 3);
  if (late.length && config.channels?.paiement) {
    for (const o of late) { o.staffAt = now; o.staffCount = (o.staffCount || 0) + 1; }
    dirty = true;
    const link = o => o.proofUrl ? `[\`${o.id}\`](${o.proofUrl})` : `\`${o.id}\``;
    try {
      const ch = client.channels.cache.get(config.channels.paiement) ?? await client.channels.fetch(config.channels.paiement);
      await ch.send({ ...v2([text('## Preuves à valider'), sep(), text(fit(late.map(o => `- ${link(o)} de <@${o.userId}> : ${fmt(o.total)}, envoyée <t:${Math.floor((o.proofAt || o.createdAt) / 1000)}:R>`)))]), allowedMentions: { parse: [] } });
    } catch (e) { console.error('[commandes] rappel :', e.message); }
  }
  if (dirty) save();
}

// La commande concernée par une capture d'écran : celle qui l'attend, sinon la dernière pas encore payée ou annulée depuis peu.
function forProof(userId, now = Date.now()) {
  const mine = (data.orders || []).filter(o => o.userId === userId).reverse();
  return mine.find(o => o.status === 'awaiting_proof')
    ?? mine.find(o => (o.status === 'awaiting_payment' && o.reminded) || (o.status === 'abandoned' && now - (o.abandonedAt || 0) < 30 * DAY));
}

function start(client) {
  const run = () => tick(client).catch(e => console.error('[commandes]', e.message));
  setTimeout(run, 60 * 1000).unref?.();
  setInterval(run, HOUR).unref?.();
}

module.exports = { start, tick, forProof };
