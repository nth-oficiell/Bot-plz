// Un fil qui dessine (voir ouvriers.js) : il reçoit les traits d'une image, la dessine avec le `toile.js` du bot et rend le PNG.
const { parentPort } = require('worker_threads');
const fs = require('fs');
const crypto = require('crypto');

// Chaque bot a sa copie de toile.js : deux copies pareilles servent une seule fois, avec les mêmes polices en mémoire.
const pareils = new Map(), vus = new Map();
function charger(file) {
  const mtime = fs.statSync(file).mtimeMs, vu = vus.get(file);
  if (vu?.mtime === mtime) return vu.mod;
  const code = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');
  let p = pareils.get(code);
  if (!p || !fs.existsSync(p.file)) { delete require.cache[file]; pareils.set(code, p = { file, mod: require(file) }); }
  if (vus.size > 200) vus.clear();
  vus.set(file, { mtime, mod: p.mod });
  return p.mod;
}

parentPort.on('message', async ({ n, type, file, w, h, traits, fin, buf, under }) => {
  try {
    const mod = charger(file);
    if (type === 'photo') return parentPort.postMessage({ n, resultat: await mod.photo(Buffer.from(buf), under) });
    const r = await mod.rejouer(w, h, traits, fin);
    if (fin === 'cliche') {
      const d = new Uint8ClampedArray(new SharedArrayBuffer(r.length)); // gardé par le bot et repris tel quel aux images suivantes
      d.set(r);
      return parentPort.postMessage({ n, resultat: d });
    }
    const image = new Uint8Array(r); // une copie à elle seule, donnée sans être recopiée
    parentPort.postMessage({ n, resultat: image }, [image.buffer]);
  } catch (e) { parentPort.postMessage({ n, erreur: e.message || 'dessin impossible' }); }
});
