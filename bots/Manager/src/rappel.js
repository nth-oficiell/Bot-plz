// Message privé au membre 3 jours avant la fin de son bot, puis le jour où il s'arrête. Une seule fois chacun.
const store = require('./store');
const ui = require('./ui');
const { fmtDate } = require('./dates');

const DAY = 86400000;
const BEFORE = 3 * DAY;
const EVERY_MS = 30 * 60000;

async function tick(client, now = Date.now()) {
  const todo = [];
  for (const sub of store.list()) {
    const end = Number(sub.expiresAt);
    if (!end || sub.disabled) continue;
    // `soonSent` et `endSent` gardent la date de fin déjà annoncée : un bot prolongé est prévenu à nouveau.
    if (end > now && end - now <= BEFORE && sub.soonSent !== end) { sub.soonSent = end; todo.push([sub, 'soon']); }
    if (end <= now && sub.endSent !== end) {
      sub.endSent = end;
      if (now - end < DAY) todo.push([sub, 'end']); // fini depuis longtemps : on ne dérange plus
    }
  }
  if (!todo.length) return 0;
  store.save(); // avant d'envoyer : un arrêt au milieu ne doit pas renvoyer les messages
  for (const [sub, kind] of todo) {
    const name = `**${sub.name || sub.product}** (n°${sub.id})`;
    const user = await client.users.fetch(sub.ownerId).catch(() => null);
    await user?.send(ui.payload(kind === 'soon'
      ? { title: 'Ton bot s\'arrête bientôt', body: `${name} s'arrête le ${fmtDate(sub.expiresAt)}.\nPour le garder, demande au propriétaire du manager de le prolonger.` }
      : { title: 'Ton bot est arrêté', body: `${name} est arrivé à la fin de sa durée.\nSes réglages sont gardés : il repart dès que le propriétaire du manager le prolonge.` })).catch(() => {});
  }
  return todo.length;
}

module.exports = { tick, EVERY_MS };
