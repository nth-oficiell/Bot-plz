const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const runner = require('../utils/runner');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const shortSha = sha => String(sha || '').slice(0, 7);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('sync')
    .setDescription('Synchroniser le code depuis GitHub et redémarrer les bots (owners)'),
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const { syncFromGithub } = require('../index');
    const res = await syncFromGithub();
    if (res.error || res.failed.length) {
      const lines = [];
      if (res.error) lines.push(`- Synchronisation impossible : ${res.error}`);
      for (const f of res.failed.slice(0, 10)) lines.push(`- ${f.rel} : ${f.error}`);
      return i.editReply(v2([
        text('## Synchronisation GitHub'),
        sep(),
        text(lines.join('\n') || 'Erreur inconnue.')
      ]));
    }
    const subs = data.subs.filter(s => s.token && !s.expired && !s.disabled && !s.suspended);
    let refreshed = 0;
    let started = 0;
    const errors = [];
    for (const s of subs) {
      try {
        runner.stop(s.id);
        runner.refreshSource(s);
        refreshed++;
        const r = await runner.start(s);
        if (r.ok) started++;
        else errors.push(`n°${s.id} (${s.product}) : ${r.error}`);
      } catch (e) {
        errors.push(`n°${s.id} (${s.product}) : ${e.message}`);
      }
      await sleep(700);
    }
    const updated = res.updated.length;
    const removed = res.removed.length;
    return i.editReply(v2([
      text('## Synchronisation GitHub'),
      sep(),
      text(
        `**Commit :** \`${shortSha(res.commitSha)}\`\n` +
        `**Fichiers téléchargés :** ${updated}${updated ? ` (\`${res.updated.slice(0, 6).join('`, `')}\`${updated > 6 ? ', …' : ''})` : ''}\n` +
        `**Fichiers supprimés :** ${removed}\n` +
        `**Bots actifs mis à jour :** ${refreshed}/${subs.length}\n` +
        `**Bots redémarrés :** ${started}/${subs.length}` +
        (errors.length ? `\n\n**Échecs :**\n${errors.slice(0, 15).map(e => `- ${e}`).join('\n')}` : '') +
        '\n\n-# Les fichiers du manager lui-même seront pris en compte au prochain redémarrage complet de l\'hébergeur.'
      )
    ]));
  }
};
