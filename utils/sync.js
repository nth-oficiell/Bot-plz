// Mise à jour depuis GitHub : /sync, le bouton « Mettre à jour » du salon GitHub et la mise à jour de nuit passent tous ici.
const { data } = require('./db');
const { text, sep, v2 } = require('./ui');
const runner = require('./runner');
const { RESTART_CODE } = require('./supervisor');

const shortSha = sha => String(sha || '').slice(0, 7);

// Fichiers du manager : un changement ici demande un redemarrage du manager.
function affectsManager(rel) {
  const p = String(rel || '');
  if (p === 'index.js' || p === 'config.js' || p === 'package.json') return true;
  return ['commands', 'events', 'handlers', 'utils'].includes(p.split('/')[0]);
}

let busy = false;
const running = () => busy;

// `show(message)` affiche l'avancement et renvoie le message Discord, que le redémarrage complétera.
async function run(options) {
  if (busy) return { busy: true };
  busy = true;
  try { return await sync(options); } finally { busy = false; }
}

async function sync({ show, source, userId = null, onlyIfChanged = false }) {
  const { syncFromGithub } = require('../index');

  const history = [];
  let current = 'Préparation de la synchronisation...';
  let lastPaint = 0;
  let timer = null;
  let stopped = false;
  let painting = Promise.resolve();

  const renderProgress = () => {
    const lines = [`**Action en cours :** ${current}`];
    if (history.length) lines.push('', ...history.slice(-4).map(s => `-# ${s}`));
    return v2([text('## Synchronisation GitHub'), sep(), text(lines.join('\n'))]);
  };
  const paint = () => {
    lastPaint = Date.now();
    painting = Promise.resolve(show(renderProgress())).catch(() => {});
    return painting;
  };
  const setProgress = message => {
    if (stopped || !message || message === current) return;
    history.push(current);
    if (history.length > 6) history.shift();
    current = message;
    if (timer) return;
    const wait = Math.max(0, 700 - (Date.now() - lastPaint));
    if (wait === 0) { paint(); return; }
    timer = setTimeout(() => { timer = null; if (!stopped) paint(); }, wait);
  };
  const stopProgress = async () => {
    stopped = true;
    if (timer) { clearTimeout(timer); timer = null; }
    await painting;
  };
  await paint();

  const res = await syncFromGithub({ onProgress: setProgress });
  if (res.error || res.failed.length) {
    await stopProgress();
    const lines = [];
    if (res.error) lines.push(`- Synchronisation impossible : ${res.error}`);
    for (const f of res.failed.slice(0, 10)) lines.push(`- ${f.rel} : ${f.error}`);
    await show(v2([text('## Synchronisation GitHub'), sep(), text(lines.join('\n').slice(0, 3600) || 'Erreur inconnue.')]));
    try {
      await require('./githublog').logSync(res, { source, userId });
    } catch {}
    return;
  }
  // Un produit retiré n'a plus de modèle à comparer : son bot est coupé et le reste du /sync continue.
  const offered = data.subs.filter(s => !runner.retired(s.product));
  for (const s of data.subs) if (!offered.includes(s)) runner.stop(s.id);
  const subs = offered.filter(s => s.token && !s.expired && !s.disabled && !s.suspended);
  const changed = [];
  const idleStarts = [];
  let kept = 0;
  const errors = [];
  const name = s => `n°${s.id} (${s.product})`;
  // Les modules manquants d'abord : les bots relances juste apres peuvent en avoir besoin.
  const deps = require('./deps');
  if (deps.missing().length) setProgress('Installation des modules manquants...');
  const modules = await deps.ensure();
  if (modules.error) errors.push(`Module ${modules.error}`);
  // Le worker sort avec RESTART_CODE : le superviseur (meme processus principal) le relance.
  const managerTouched = [...res.updated, ...res.removed].some(affectsManager);
  const restart = managerTouched && process.env.MANAGER_CHILD === '1';
  // Compare chaque copie client avec le modele du bot : seuls les bots modifies sont relances.
  const known = new Map();
  const differs = s => { const d = runner.sourceDiff(s, known); return d.missing || d.added.length + d.removed.length + d.changed.length > 0; };
  for (const s of subs) {
    try {
      if (differs(s)) changed.push(s);
      else if (runner.isRunning(s.id)) kept++;
      else idleStarts.push(s);
    } catch (e) {
      errors.push(`${name(s)} : ${e.message}`);
    }
    await new Promise(setImmediate); // les bots en ligne continuent de répondre pendant la comparaison
  }
  let refreshed = 0;
  let restarted = 0;
  let startedIdle = 0;
  const refresh = s => {
    try {
      runner.refreshSource(s);
      refreshed++;
    } catch (e) {
      errors.push(`${name(s)} : ${e.message}`);
    }
  };
  const start = async s => {
    if (runner.inMaintenance(s)) return;
    const r = await runner.start(s).catch(e => ({ ok: false, error: e.message }));
    if (r.ok && changed.includes(s)) restarted++;
    else if (r.ok) startedIdle++;
    else if (!r.superseded) errors.push(`${name(s)} : ${r.error}`);
  };
  if (restart) {
    // Le manager va redemarrer et relancer tous les bots : les redemarrer ici les couperait deux fois.
    for (const s of changed) {
      setProgress(`Bot ${name(s)} : copie des fichiers...`);
      runner.stop(s.id);
      refresh(s);
      await new Promise(setImmediate);
    }
  } else {
    // Plusieurs bots a la fois, chacun coupe seulement le temps de sa propre copie.
    const list = [...changed, ...idleStarts];
    await Promise.all(Array.from({ length: Math.min(8, list.length) }, async () => {
      while (list.length) {
        const s = list.shift();
        setProgress(`Bot ${name(s)} : redémarrage...`);
        if (changed.includes(s)) { runner.stop(s.id); refresh(s); }
        await start(s);
      }
    }));
  }
  // Les bots arrêtés ou suspendus reçoivent aussi le nouveau code, sans démarrer : sinon ils repartiraient avec l'ancien.
  for (const s of offered.filter(x => !x.expired && !subs.includes(x) && !runner.isRunning(x.id))) {
    try {
      const d = runner.sourceDiff(s, known);
      if (!d.missing && d.added.length + d.removed.length + d.changed.length) runner.refreshSource(s);
    } catch (e) {
      errors.push(`${name(s)} : ${e.message}`);
    }
  }
  await stopProgress();
  const updated = res.updated.length;
  const removed = res.removed.length;
  const footer = restart ? `Le manager redémarre avec ${subs.length > 1 ? 'tous les bots' : 'le bot'}...`
    : managerTouched ? "Redémarrage automatique impossible : redémarre le serveur depuis l'hébergeur."
      : 'Aucun fichier du manager modifié : le manager ne redémarre pas.';
  const moved = restart ? [] : [
    `**Bots redémarrés :** ${restarted}${changed.length ? `/${changed.length}` : ''}`,
    `**Bots laissés actifs (déjà à jour) :** ${kept}`,
  ];
  // Le manager qui redémarre annonce la mise à jour après (events/ready.js) ; sinon, c'est ici.
  const maj = require('./maj'), annonce = restart ? '' : maj.line(await maj.announce(res.commitSha).catch(e => { console.error('[maj]', e); return null; }));
  const logLines = [
    `**Bots mis à jour :** ${refreshed}/${subs.length}`,
    ...moved,
    startedIdle ? `**Bots relancés (arrêtés, déjà à jour) :** ${startedIdle}` : '',
    errors.length ? `**Échecs :**\n${errors.slice(0, 10).map(e => `- ${e}`).join('\n')}` : ''
  ].filter(Boolean);
  const logTask = Promise.resolve()
    .then(() => require('./githublog').logSync(res, { source, userId, lines: logLines, onlyIfChanged }))
    .catch(() => {});
  const lines = [
    `**Commit :** \`${shortSha(res.commitSha)}\``,
    `**Fichiers téléchargés :** ${updated}${updated ? ` (\`${res.updated.slice(0, 6).join('`, `')}\`${updated > 6 ? ', …' : ''})` : ''}`,
    `**Fichiers supprimés :** ${removed}`,
    `**Bots mis à jour :** ${refreshed}/${subs.length}`,
    ...moved,
    modules.installed.length ? `**Modules installés :** ${modules.installed.join(', ')}` : '',
    startedIdle ? `**Bots relancés (arrêtés, déjà à jour) :** ${startedIdle}` : '',
    annonce,
    errors.length ? `\n**Échecs :**\n${errors.slice(0, 15).map(e => `- ${e.slice(0, 180)}`).join('\n')}` : '',
  ].filter(Boolean).join('\n');
  const [message] = await Promise.all([
    // Réponse impossible (plus de 15 minutes, par exemple) : le manager doit quand même redémarrer juste après.
    Promise.resolve(show(v2([text('## Synchronisation GitHub'), sep(), text(`${lines}\n\n-# ${footer}`)])))
      .catch(e => console.error('[sync] réponse :', e.message)),
    logTask
  ]);
  if (!restart) return;
  require('./relance').plan({ commitSha: res.commitSha, message, lines });
  process.exit(RESTART_CODE);
}

// Relu à chaque fois : la page « Manager » du site peut changer les réglages en route.
const config = () => require('../config');
const owner = id => (config().ownerIds || []).map(String).includes(String(id));

// Réponse à une commande ou à un bouton.
async function reply(i, source) {
  if (!owner(i.user.id)) return i.reply(v2([text('Cette action est réservée aux owners.')]));
  if (busy) return i.reply(v2([text('Une mise à jour est déjà en cours. Attends sa fin, puis réessaie si besoin.')]));
  await i.deferReply();
  return run({ show: m => i.editReply(m), source, userId: i.user.id });
}

// Mise à jour de nuit, si elle est activée sur le site (page « Manager », Technique) : une fois par nuit, entre 5 h et 6 h à Paris.
const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
let lastNight = '';
function night(now = Date.now()) {
  if (config().autoSync !== true || busy) return false;
  const p = Object.fromEntries(clock.formatToParts(now).map(x => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  if (p.hour !== '05' || lastNight === day) return false;
  lastNight = day;
  run({ show: async () => null, source: 'Mise à jour de nuit', onlyIfChanged: true }).catch(e => console.error('[sync] nuit :', e.message));
  return true;
}
function start() { setInterval(() => night(), 10 * 60 * 1000).unref(); }

module.exports = { run, running, reply, start, night, affectsManager };
