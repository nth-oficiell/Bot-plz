'use strict';

// Mises à jour de l'appli iOS : GitHub Actions construit l'IPA (non signé) et le publie dans la branche
// ios-build, avec version.json (version + empreinte SHA-256). Le manager les lit et les donne à l'appli,
// qui n'a aucun token GitHub. L'appli vérifie l'empreinte avant de proposer le fichier à signer.
const crypto = require('crypto');
const { ghGet } = require('./repofiles');

const BRANCH_IOS = 'ios-build';
const CHECK_MS = 5 * 60 * 1000;

let kept = null;     // { at, sha, info, bytes }
let failedAt = 0;    // rien trouvé : on n'insiste pas à chaque demande
let running = null;  // une seule recherche à la fois

// Un fichier coupé ou remplacé à moitié n'est jamais proposé.
function check(text, bytes) {
  const v = JSON.parse(text);
  const ok = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(v.version) && /^[0-9a-f]{64}$/.test(v.sha256)
    && crypto.createHash('sha256').update(bytes).digest('hex') === v.sha256;
  if (!ok) throw new Error('version.json ne correspond pas à GlowBots.ipa');
  return { version: v.version, sha256: v.sha256, size: bytes.length };
}

async function fromGithub() {
  const list = await ghGet(`/contents/dist?ref=${encodeURIComponent(BRANCH_IOS)}`);
  if (!Array.isArray(list)) throw new Error('dossier dist/ introuvable dans la branche ios-build');
  const sha = name => (list.find(f => f.name === name) || {}).sha;
  const [json, ipa] = [sha('version.json'), sha('GlowBots.ipa')];
  if (!json || !ipa) throw new Error('branche ios-build incomplète');
  const key = `${json}/${ipa}`;
  if (kept && kept.sha === key) return { ...kept, at: Date.now() };
  const blob = async id => Buffer.from((await ghGet(`/git/blobs/${id}`)).content, 'base64');
  const [text, bytes] = await Promise.all([blob(json), blob(ipa)]);
  return { at: Date.now(), sha: key, info: check(text.toString('utf8'), bytes), bytes };
}

async function latest() {
  if (kept && Date.now() - kept.at < CHECK_MS) return kept;
  if (!kept && Date.now() - failedAt < CHECK_MS) return null;
  running ||= fromGithub()
    .catch(e => {
      if (kept) return { ...kept, at: Date.now() };
      console.warn('[ios] mise à jour non lue sur GitHub :', e.message);
      return null;
    })
    .then(r => {
      if (r) kept = r;
      else failedAt = Date.now();
      return r;
    })
    .finally(() => { running = null; });
  return running;
}

module.exports = { latest, check, _reset: () => { kept = null; failedAt = 0; running = null; } };
