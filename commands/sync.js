const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const runner = require('../utils/runner');
const { RESTART_CODE } = require('../utils/supervisor');

const shortSha = sha => String(sha || '').slice(0, 7);

// Fichiers du manager : un changement ici demande un redemarrage du manager.
function affectsManager(rel) {
  const p = String(rel || '');
  if (p === 'index.js' || p === 'config.js' || p === 'package.json') return true;
  return ['commands', 'events', 'handlers', 'utils'].includes(p.split('/')[0]);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('sync')
    .setDescription('Synchroniser le code depuis GitHub et redémarrer seulement les bots modifiés (owners)'),
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    await i.deferReply();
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
      painting = i.editReply(renderProgress()).catch(() => {});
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
      await i.editReply(v2([
        text('## Synchronisation GitHub'),
        sep(),
        text(lines.join('\n') || 'Erreur inconnue.')
      ]));
      try {
        await require('../utils/githublog').logSync(res, { source: '/sync', userId: i.user.id });
      } catch {}
      return;
    }
    const subs = data.subs.filter(s => s.token && !s.expired && !s.disabled && !s.suspended);
    const changed = [];
    const idleStarts = [];
    let kept = 0;
    const errors = [];
    // Les modules manquants d'abord : les bots relances juste apres peuvent en avoir besoin.
    const deps = require('../utils/deps');
    if (deps.missing().length) setProgress('Installation des modules manquants...');
    const modules = await deps.ensure();
    if (modules.error) errors.push(`Module ${modules.error}`);
    // Compare chaque copie client avec le modele du bot : seuls les bots modifies sont relances.
    for (const s of subs) {
      try {
        const diff = runner.sourceDiff(s);
        const files = diff.added.length + diff.removed.length + diff.changed.length;
        if (diff.missing || files > 0) changed.push(s);
        else if (runner.isRunning(s.id)) kept++;
        else idleStarts.push(s);
      } catch (e) {
        errors.push(`n°${s.id} (${s.product}) : ${e.message}`);
      }
    }
    for (const s of changed) {
      setProgress(`Bot n°${s.id} (${s.product}) : arrêt...`);
      runner.stop(s.id);
    }
    let refreshed = 0;
    for (const s of changed) {
      try {
        setProgress(`Bot n°${s.id} (${s.product}) : copie des fichiers...`);
        runner.refreshSource(s);
        refreshed++;
      } catch (e) {
        errors.push(`n°${s.id} (${s.product}) : ${e.message}`);
      }
    }
    // Les bots arrêtés ou suspendus reçoivent aussi le nouveau code, sans démarrer : sinon ils repartiraient avec l'ancien.
    for (const s of data.subs.filter(x => !x.expired && !subs.includes(x) && !runner.isRunning(x.id))) {
      try {
        const d = runner.sourceDiff(s);
        if (!d.missing && d.added.length + d.removed.length + d.changed.length) runner.refreshSource(s);
      } catch (e) {
        errors.push(`n°${s.id} (${s.product}) : ${e.message}`);
      }
    }
    let restarted = 0;
    let startedIdle = 0;
    for (const s of [...changed, ...idleStarts]) {
      if (runner.inMaintenance(s)) continue;
      const isChanged = changed.includes(s);
      try {
        setProgress(`Bot n°${s.id} (${s.product}) : démarrage...`);
        const r = await runner.start(s);
        if (r.ok) {
          if (isChanged) restarted++;
          else startedIdle++;
        } else if (!r.superseded) {
          errors.push(`n°${s.id} (${s.product}) : ${r.error}`);
        }
      } catch (e) {
        errors.push(`n°${s.id} (${s.product}) : ${e.message}`);
      }
    }
    await stopProgress();
    const updated = res.updated.length;
    const removed = res.removed.length;
    const managerTouched = [...res.updated, ...res.removed].some(affectsManager);
    let footer;
    // Le worker sort avec RESTART_CODE : le superviseur (meme processus principal) le relance.
    const canRestart = process.env.MANAGER_CHILD === '1';
    let restart = false;
    if (managerTouched) {
      if (canRestart) {
        restart = true;
        footer = 'Le manager redémarre automatiquement pour appliquer ses propres fichiers.';
      } else {
        footer = "Redémarrage automatique impossible : redémarre le serveur depuis l'hébergeur.";
      }
    } else {
      footer = 'Aucun fichier du manager modifié : le manager ne redémarre pas.';
    }
    const logLines = [
      `**Bots mis à jour :** ${refreshed}/${subs.length}`,
      `**Bots redémarrés :** ${restarted}${changed.length ? `/${changed.length}` : ''}`,
      `**Bots laissés actifs (déjà à jour) :** ${kept}`,
      startedIdle ? `**Bots relancés (arrêtés, déjà à jour) :** ${startedIdle}` : '',
      errors.length ? `**Échecs :**\n${errors.slice(0, 10).map(e => `- ${e}`).join('\n')}` : ''
    ].filter(Boolean);
    const logTask = Promise.resolve()
      .then(() => require('../utils/githublog').logSync(res, { source: '/sync', userId: i.user.id, lines: logLines }))
      .catch(() => {});
    await Promise.all([
      i.editReply(v2([
        text('## Synchronisation GitHub'),
        sep(),
        text(
          `**Commit :** \`${shortSha(res.commitSha)}\`\n` +
          `**Fichiers téléchargés :** ${updated}${updated ? ` (\`${res.updated.slice(0, 6).join('`, `')}\`${updated > 6 ? ', …' : ''})` : ''}\n` +
          `**Fichiers supprimés :** ${removed}\n` +
          `**Bots mis à jour :** ${refreshed}/${subs.length}\n` +
          `**Bots redémarrés :** ${restarted}${changed.length ? `/${changed.length}` : ''}\n` +
          `**Bots laissés actifs (déjà à jour) :** ${kept}` +
          (modules.installed.length ? `\n**Modules installés :** ${modules.installed.join(', ')}` : '') +
          (startedIdle ? `\n**Bots relancés (arrêtés, déjà à jour) :** ${startedIdle}` : '') +
          (errors.length ? `\n\n**Échecs :**\n${errors.slice(0, 15).map(e => `- ${e.slice(0, 180)}`).join('\n')}` : '') +
          `\n\n-# ${footer}`
        )
      // Réponse impossible (plus de 15 minutes, par exemple) : le manager doit quand même redémarrer juste après.
      ])).catch(e => console.error('[sync] réponse :', e.message)),
      logTask
    ]);
    if (restart) setTimeout(() => process.exit(RESTART_CODE), 700);
  }
};
