const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const TIMEOUT_MS = 180000;

// Les modules demandes par package.json et absents de node_modules.
function missing(root = ROOT) {
  let deps;
  try { deps = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies || {}; } catch { return []; }
  return Object.keys(deps).filter(n => !fs.existsSync(path.join(root, 'node_modules', n, 'package.json'))).map(n => ({ name: n, spec: `${n}@${deps[n]}` }));
}

function npm(args, cwd) {
  return new Promise((resolve, reject) => {
    execFile('npm', args, { cwd, timeout: TIMEOUT_MS, windowsHide: true, shell: process.platform === 'win32', maxBuffer: 1 << 24 }, (e, out, err) => {
      if (!e) return resolve();
      const why = e.code === 'ENOENT' ? 'npm est introuvable sur ce serveur' : e.killed ? 'npm a mis trop de temps' : String(err || e.message).trim().split('\n')[0].slice(0, 200);
      reject(new Error(why));
    });
  });
}

// Ajoute dans node_modules ce qui manque, sans rien remplacer ni effacer.
function addMissing(from, to) {
  for (const n of fs.readdirSync(from)) {
    if (n.startsWith('.')) continue;
    const a = path.join(from, n);
    const b = path.join(to, n);
    if (n.startsWith('@')) { fs.mkdirSync(b, { recursive: true }); addMissing(a, b); continue; }
    if (fs.existsSync(path.join(b, 'package.json'))) continue;
    // Copie a cote puis renommage : une copie coupee en route ne passe jamais pour un module installe.
    const half = path.join(to, `.${n}-en-cours`);
    fs.rmSync(half, { recursive: true, force: true });
    fs.cpSync(a, half, { recursive: true });
    fs.rmSync(b, { recursive: true, force: true });
    fs.renameSync(half, b);
  }
}

let running = null;
// Installe les modules manquants. L'installation se fait dans un dossier a part, car un
// « npm install » direct effacerait les modules ajoutes a la main sur le serveur.
// Ne lance jamais d'erreur : renvoie { installed, error }.
function ensure(root = ROOT) {
  running ||= (async () => {
    const list = missing(root);
    if (!list.length) return { installed: [], error: null };
    const names = list.map(x => x.name);
    console.log(`[modules] Installation de ${names.join(', ')}...`);
    let tmp = null;
    try {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glow-modules-'));
      fs.writeFileSync(path.join(tmp, 'package.json'), '{"private":true}');
      await npm(['install', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts', ...list.map(x => process.platform === 'win32' ? `"${x.spec}"` : x.spec)], tmp);
      fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
      // Les modules demandes passent en dernier : s'ils sont la, leurs propres dependances le sont aussi.
      const from = path.join(tmp, 'node_modules');
      const late = path.join(tmp, 'demandes');
      for (const n of names) { fs.mkdirSync(path.dirname(path.join(late, n)), { recursive: true }); fs.renameSync(path.join(from, n), path.join(late, n)); }
      addMissing(from, path.join(root, 'node_modules'));
      addMissing(late, path.join(root, 'node_modules'));
      console.log(`[modules] Installé : ${names.join(', ')}`);
      return { installed: names, error: null };
    } catch (e) {
      console.error(`[modules] Installation impossible (${names.join(', ')}) : ${e.message}`);
      return { installed: [], error: `${names.join(', ')} : ${e.message}` };
    } finally {
      if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
  })().finally(() => { running = null; });
  return running;
}

module.exports = { missing, ensure };
