const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const runner = require('../utils/runner');

// Bots relances en parallele (16 connexions a la fois) avec suivi de progression.
const CONCURRENCY = 16;
const PAINT_MS = 800;

async function runPool(items, limit, worker) {
  let next = 0;
  const run = async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('restartall')
    .setDescription('Redémarrer tous les bots actifs (owners)'),
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    await i.deferReply();

    const subs = data.subs.filter(s => s.token && !s.expired && !s.disabled && !s.suspended && !runner.inMaintenance(s) && !runner.retired(s.product));
    const total = subs.length;
    const t0 = Date.now();
    if (!total) {
      return i.editReply(v2([text('## Redémarrage des bots'), sep(), text('Aucun bot actif à redémarrer.')]));
    }

    // Etat de chaque bot : en attente, en cours, pret, echec ou remplace.
    const states = new Map(subs.map(s => [s.id, { sub: s, state: 'wait', error: '' }]));
    const history = [];
    let current = `Arrêt des anciens bots (${total})...`;
    let lastPaint = 0;
    let timer = null;
    let stopped = false;
    let painting = Promise.resolve();

    const count = () => {
      let done = 0;
      let ok = 0;
      let skipped = 0;
      let fails = 0;
      for (const st of states.values()) {
        if (st.state === 'ok' || st.state === 'fail' || st.state === 'skipped') done++;
        if (st.state === 'ok') ok++;
        if (st.state === 'fail') fails++;
        if (st.state === 'skipped') skipped++;
      }
      return { done, ok, skipped, fails };
    };

    const render = () => {
      const c = count();
      const lines = [
        `**Action en cours :** ${current}`,
        `**Progression :** ${c.done}/${total} bot(s) — ${c.ok} prêt(s)${c.fails ? `, ${c.fails} échec(s)` : ''}${c.skipped ? `, ${c.skipped} remplacé(s)` : ''}`,
      ];
      const recent = history.slice(-6);
      if (recent.length) lines.push('', ...recent.map(h => `-# ${h}`));
      const fails = [...states.values()].filter(st => st.state === 'fail').slice(0, 6);
      if (fails.length) {
        lines.push('', ...fails.map(st => `-# Échec n°${st.sub.id} (${st.sub.product}) : ${st.error}`));
      }
      return v2([text('## Redémarrage des bots'), sep(), text(lines.join('\n'))]);
    };

    const paint = () => {
      lastPaint = Date.now();
      painting = i.editReply(render()).catch(() => {});
      return painting;
    };

    // Limite les editions du message (Discord accepte quelques editions par seconde).
    const schedule = () => {
      if (stopped || timer) return;
      const wait = Math.max(0, PAINT_MS - (Date.now() - lastPaint));
      if (wait === 0) { paint(); return; }
      timer = setTimeout(() => { timer = null; if (!stopped) paint(); }, wait);
    };

    const stopProgress = async () => {
      stopped = true;
      if (timer) { clearTimeout(timer); timer = null; }
      await painting;
    };

    // 1. Affichage immediat des etapes, puis arret de tous les anciens clients (rapide, sans attente).
    await paint();
    for (const s of subs) runner.stop(s.id);
    current = 'Connexion des bots...';
    await paint();

    // 2. Demarrage en parallele, avec suivi bot par bot.
    await runPool(subs, CONCURRENCY, async s => {
      const st = states.get(s.id);
      st.state = 'run';
      current = `Connexion de n°${s.id} (${s.product})...`;
      schedule();
      const startedAt = Date.now();
      let r;
      try {
        r = await runner.start(s);
      } catch (e) {
        r = { ok: false, error: e.message };
      }
      const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
      if (r.ok) {
        st.state = 'ok';
        history.push(`n°${s.id} ${s.product} : prêt (${sec} s)`);
      } else if (r.superseded) {
        st.state = 'skipped';
        history.push(`n°${s.id} ${s.product} : remplacé par un autre démarrage`);
      } else {
        st.state = 'fail';
        st.error = r.error || 'erreur inconnue';
        history.push(`n°${s.id} ${s.product} : échec (${st.error})`);
      }
      if (history.length > 30) history.shift();
      const c = count();
      current = `Connexion des bots : ${c.done}/${total} terminé(s)...`;
      schedule();
    });

    await stopProgress();

    // 3. Bilan final.
    const c = count();
    const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
    const fails = [...states.values()].filter(st => st.state === 'fail');
    const lines = [
      `**Bots redémarrés :** ${c.ok}/${total}`,
      `**Durée :** ${elapsed} s`,
    ];
    if (c.skipped) lines.push(`**Remplacés par un autre démarrage :** ${c.skipped}`);
    if (fails.length) {
      lines.push('', '**Échecs :**', ...fails.slice(0, 15).map(st => `- n°${st.sub.id} (${st.sub.product}) : ${st.error}`));
      if (fails.length > 15) lines.push(`- et ${fails.length - 15} autre(s)`);
    }
    return i.editReply(v2([text('## Redémarrage des bots'), sep(), text(lines.join('\n'))]));
  }
};
