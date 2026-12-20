const { spawn } = require('child_process');

// Code de sortie du worker qui demande un redemarrage interne (commande /sync).
const RESTART_CODE = 75;
const RELAUNCH_DELAY_MS = 200;

// Superviseur : garde le processus lance par l'hebergeur en vie et relance le manager
// (worker) dans le meme groupe de processus lors d'un /sync. Aucun processus detache cache.
function runSupervisor(entry, options = {}) {
  const env = options.env || process.env;
  const node = options.node || process.execPath;
  const cwd = options.cwd || undefined;
  let child = null;
  let stopping = false;
  let restarts = 0;

  const launch = () => {
    child = spawn(node, [entry], {
      cwd,
      stdio: 'inherit',
      env: { ...env, MANAGER_CHILD: '1' },
      windowsHide: true,
    });
    child.on('error', (e) => {
      console.error('[manager] relance impossible :', e.message);
      process.exit(1);
    });
    child.on('exit', (code, signal) => {
      child = null;
      if (stopping) {
        process.exit(code ?? 0);
        return;
      }
      if (code === RESTART_CODE) {
        restarts++;
        console.log('[manager] Redemarrage interne du manager...');
        setTimeout(launch, RELAUNCH_DELAY_MS);
        return;
      }
      if (signal) {
        try { process.kill(process.pid, signal); } catch { process.exit(1); }
        return;
      }
      process.exit(code ?? 0);
    });
  };

  const stop = (signal) => {
    stopping = true;
    if (child) {
      try { child.kill(signal); } catch {}
    } else {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  launch();
  return { restarts: () => restarts, child: () => child };
}

module.exports = { RESTART_CODE, RELAUNCH_DELAY_MS, runSupervisor };
