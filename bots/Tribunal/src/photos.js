// Les photos des images : téléchargées une fois, gardées, avec les parties transparentes à la couleur du fond.
const { photo } = require('./toile');

const asking = new Map(); // demandes en cours : une seule à la fois par serveur ou par photo
function once(key, job) {
  if (!asking.has(key)) asking.set(key, job().finally(() => asking.delete(key)));
  return asking.get(key);
}
const pics = new Map(); // fond et adresse -> { at, img }
async function picture(url, ms = 6000, under = '#242140') {
  if (!url) return null;
  const key = `${under} ${url}`, hit = pics.get(key);
  // L'adresse change quand la photo change : une photo reçue reste bonne, un échec est réessayé après une minute.
  if (hit && (hit.img || Date.now() - hit.at < 60000)) return hit.img;
  return once(key, async () => {
    const img = await download(url, ms, under);
    if (pics.size >= 300) pics.delete(pics.keys().next().value);
    pics.set(key, { at: Date.now(), img });
    return img;
  });
}
async function download(url, ms, under) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    return await photo(Buffer.from(await r.arrayBuffer()), under);
  } catch { return null; }
}
// Membres pas encore connus du bot, demandés en une fois ; deux secondes au plus, sinon l'image part sans eux.
async function known(g, ids) {
  const user = ids.filter(id => !g.members.cache.has(id));
  if (user.length) await g.members.fetch({ user, time: 2000 }).catch(() => null);
}

module.exports = { once, picture, known };
