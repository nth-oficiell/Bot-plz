// Relais de redemarrage du manager, lance par /sync juste avant l'arret du processus.
// Il attend la fin de l'ancien PID, laisse une chance a l'hebergeur de relancer le manager
// de lui-meme, puis relance `node index.js` si aucun manager ne tourne (verrou data/manager.pid).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const PID_FILE = path.join(DATA, 'manager.pid');
const LOG_FILE = path.join(DATA, 'restart.log');
const OLD_PID = Number(process.argv[2]) || 0;
const ENTRY = process.env.MANAGER_RESTART_ENTRY || 'index.js';
const HOST_WAIT_MS = Math.max(0, Number(process.env.MANAGER_RESTART_WAIT_MS ?? 4000));
const MAX_WAIT_MS = 60 * 1000;

function log(message) {
  try {
    fs.mkdirSync(DATA, { recursive: true });
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [relais ${process.pid}] ${message}\n`);
  } catch {}
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function alive(pid) {
  if (!pid || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function lockOwner() {
  try { return Number(fs.readFileSync(PID_FILE, 'utf8').trim()) || 0; } catch { return 0; }
}

(async () => {
  log(`demarrage (ancien PID ${OLD_PID || 'inconnu'})`);
  const deadline = Date.now() + MAX_WAIT_MS;
  while (alive(OLD_PID) && Date.now() < deadline) await sleep(200);
  if (alive(OLD_PID)) {
    log(`ancien PID ${OLD_PID} toujours actif apres ${MAX_WAIT_MS / 1000}s : abandon.`);
    return;
  }
  if (HOST_WAIT_MS) await sleep(HOST_WAIT_MS);
  const owner = lockOwner();
  if (owner && owner !== OLD_PID && alive(owner)) {
    log(`un manager tourne deja (PID ${owner}) : pas de relance.`);
    return;
  }
  const entryPath = path.resolve(ROOT, ENTRY);
  if (!fs.existsSync(entryPath)) {
    log(`point d'entree introuvable : ${entryPath}`);
    return;
  }
  log(`relance du manager (${ENTRY})...`);
  try {
    const out = fs.openSync(LOG_FILE, 'a');
    const child = spawn(process.execPath, [entryPath], {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', out, out],
      windowsHide: true,
      env: process.env
    });
    child.on('error', e => log(`erreur de lancement : ${e.message}`));
    child.unref();
    try { fs.closeSync(out); } catch {}
    log(`manager relance (PID ${child.pid}). Sa sortie est ajoutee dans data/restart.log.`);
  } catch (e) {
    log(`relance impossible : ${e.message}`);
  }
})().catch(e => log(`erreur : ${e.message}`));
