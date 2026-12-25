'use strict';

// Mises à jour de l'appli Windows : la dernière version est dans le dossier appli/ du dépôt GitHub.
// Le dépôt est privé et l'appli n'a aucun token : c'est donc le manager qui va la chercher, puis la lui donne.
// L'appli vérifie elle-même la signature avant d'installer quoi que ce soit.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ghGet, BRANCH } = require('./repofiles');

const CHECK_MS = 5 * 60 * 1000;
const LOCAL = path.join(__dirname, '..', 'appli');

let kept = null;     // { at, sha, info, bytes }
let failedAt = 0;    // rien trouvé : on n'insiste pas à chaque demande
let running = null;  // une seule recherche à la fois

// Un installateur coupé ou remplacé à moitié n'est jamais proposé.
function check(text, bytes) {
  const v = JSON.parse(text);
  const ok = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v.version) && /^[0-9a-f]{64}$/.test(v.sha256) && /^[0-9a-f]{128}$/.test(v.signature)
    && crypto.createHash('sha256').update(bytes).digest('hex') === v.sha256;
  if (!ok) throw new Error('version.json ne correspond pas à installer.exe');
  return { version: v.version, sha256: v.sha256, signature: v.signature, size: bytes.length };
}

async function fromGithub() {
  const list = await ghGet(`/contents/appli?ref=${encodeURIComponent(BRANCH)}`);
  const sha = name => (list.find(f => f.name === name) || {}).sha;
  const [json, exe] = [sha('version.json'), sha('installer.exe')];
  if (!json || !exe) throw new Error('dossier appli/ incomplet sur GitHub');
  const key = `${json}/${exe}`;
  if (kept && kept.sha === key) return { ...kept, at: Date.now() };
  const blob = async id => Buffer.from((await ghGet(`/git/blobs/${id}`)).content, 'base64');
  const [text, bytes] = await Promise.all([blob(json), blob(exe)]);
  return { at: Date.now(), sha: key, info: check(text.toString('utf8'), bytes), bytes };
}

// Sans GitHub (pas de token, panne), la version reçue au dernier /sync.
async function fromDisk() {
  const [text, bytes] = await Promise.all([fs.promises.readFile(path.join(LOCAL, 'version.json'), 'utf8'), fs.promises.readFile(path.join(LOCAL, 'installer.exe'))]);
  return { at: Date.now(), sha: '', info: check(text, bytes), bytes };
}

async function latest() {
  if (kept && Date.now() - kept.at < CHECK_MS) return kept;
  if (!kept && Date.now() - failedAt < CHECK_MS) return null;
  running ||= fromGithub()
    .catch(e => {
      if (kept) return { ...kept, at: Date.now() };
      console.warn("[appli] mise à jour non lue sur GitHub, j'utilise celle du disque :", e.message);
      return fromDisk();
    })
    .then(r => { kept = r; return r; }, () => { failedAt = Date.now(); return null; })
    .finally(() => { running = null; });
  return running;
}

module.exports = { latest };
