// Les preuves : des fichiers renvoyés dans le message du bot (les liens des formulaires expirent), ou des liens.
// Dans les données : { name } pour un fichier joint au message, { url } pour un lien.
// Discord ne liste pas dans message.attachments les fichiers montrés par un container : pour les garder à
// chaque modification, il faut les renommer un par un ({ id, filename }), pris dans les composants.
const { AttachmentBuilder } = require('discord.js');
const run = require('./run');

const MEDIA = /\.(png|jpe?g|gif|webp|mp4|mov|webm)$/i;
const UN = 10 * 1024 * 1024, TOUT = 25 * 1024 * 1024, MAX = 10;

// Des fichiers reçus (Attachment) -> [{ name, url }], ou une phrase qui dit pourquoi non.
function verifie(recus, deja = 0) {
  const liste = [...(recus?.values?.() || recus || [])].filter(Boolean);
  if (deja + liste.length > MAX) run.refus(`${MAX} preuves au plus.`);
  let total = 0;
  return liste.map((f, k) => {
    const ext = MEDIA.exec(f.name || '')?.[1] || /^(?:image|video)\/(png|jpeg|gif|webp|mp4|webm)/.exec(f.contentType || '')?.[1];
    if (!ext) run.refus('Seules les images et les vidéos sont prises.', 'Pour le reste, mets un lien.');
    total += f.size || 0;
    if (f.size > UN || total > TOUT) run.refus('Ce fichier est trop gros : 10 Mo au plus par fichier, 25 Mo en tout.');
    return { name: `preuve-${Date.now().toString(36)}-${deja + k}.${ext.toLowerCase()}`, url: f.url };
  });
}
const joindre = f => new AttachmentBuilder(f.data || f.url, { name: f.name });

// Les fichiers déjà portés par un message : nom -> { id, url }.
function montres(message) {
  const out = new Map();
  const lire = o => {
    if (!o || typeof o !== 'object') return;
    if (o.attachment_id && o.url) out.set(decodeURIComponent(o.url.split('?')[0].split('/').pop()), { id: o.attachment_id, url: o.url });
    Object.values(o).forEach(lire);
  };
  lire((message?.components || []).map(c => (c.toJSON ? c.toJSON() : c)));
  for (const x of message?.attachments?.values?.() || []) out.set(x.name, { id: x.id, url: x.url });
  return out;
}
// Ajoute à un payload les fichiers neufs, et garde ceux du message nommés dans `garder`.
function joints(payload, neufs = [], message = null, garder = []) {
  const la = montres(message);
  return {
    ...payload,
    ...(neufs.length ? { files: neufs.map(joindre) } : {}),
    attachments: garder.filter(n => la.has(n)).map(n => ({ id: la.get(n).id, filename: n })),
  };
}
// Modifie un message en gardant ses fichiers. Si Discord refuse de les reprendre par leur numéro, ils sont renvoyés.
async function modifie(envoi, payload, neufs = [], message = null, garder = []) {
  try { return await envoi(joints(payload, neufs, message, garder)); } catch (e) {
    const la = montres(message), gardes = garder.filter(n => la.has(n)).map(n => ({ name: n, url: la.get(n).url }));
    if (!gardes.length || e.code !== 50035) throw e;
    return envoi(joints(payload, [...neufs, ...gardes]));
  }
}
// Les adresses à montrer dans la galerie, pour les fichiers présents dans le message.
const galerie = (proofs, presents) => proofs.filter(p => p.name && presents.has(p.name)).map(p => `attachment://${p.name}`);

module.exports = { MAX, verifie, joints, modifie, montres, galerie };
