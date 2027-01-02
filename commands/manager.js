const fs = require('fs');
const path = require('path');
const { SlashCommandBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, row, v2, v2eph } = require('../utils/ui');
const runner = require('../utils/runner');

const botsDir = path.join(__dirname, '..', config.botsFolder || 'bots');

function productNames() {
  try {
    return fs.readdirSync(botsDir, { withFileTypes: true })
      .filter(d => d.isDirectory() && d.name !== 'Manager' && fs.existsSync(path.join(botsDir, d.name, 'product.json')))
      .map(d => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

function managers() {
  return data.subs.filter(s => s.product === 'Manager');
}

const allowedLabel = list => (Array.isArray(list) && list.length ? list.join(', ') : 'aucun');

// La liste des Manager vendus, dix par page.
function listPage(page = 0) {
  const list = managers().sort((a, b) => a.id - b.id);
  if (!list.length) {
    return [
      text('## Bots Manager'),
      sep(),
      text("Aucun bot Manager pour le moment. Ajoute le produit `Manager` à un membre avec `/add bot` ou vends-le avec `/buybot`.")
    ];
  }
  const pages = Math.ceil(list.length / 10), p = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const lines = list.slice(p * 10, p * 10 + 10).map(s => `**#${s.id} ${s.name ?? 'Non setup'}** : <@${s.ownerId}> \`${s.ownerId}\`\n-# Bots autorisés : ${allowedLabel(s.allowedProducts).slice(0, 200)}${s.token ? '' : ', sans token'}${s.expired ? ', expiré' : ''}`);
  const nav = (label, to, off) => new ButtonBuilder().setCustomId(`mgr_list:${to}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(off);
  return [
    text(`## Bots Manager (${list.length})`),
    sep(),
    text(lines.join('\n') + (pages > 1 ? `\n-# Page ${p + 1} sur ${pages}` : '')),
    pages > 1 ? row(nav('Précédent', p - 1, p === 0), nav('Suivant', p + 1, p === pages - 1)) : null,
    sep(),
    text('-# Modifier les accès : `/manager definir`')
  ].filter(Boolean);
}

const botOption = o => o
  .setName('bot')
  .setDescription('Bot Manager vendu (numéro)')
  .setRequired(true)
  .setAutocomplete(true);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('manager')
    .setDescription('Gérer les bots Manager revendeurs (owners)')
    .addSubcommand(sc => sc
      .setName('liste')
      .setDescription('Lister les bots Manager vendus et leurs bots autorisés'))
    .addSubcommand(sc => sc
      .setName('voir')
      .setDescription("Voir les bots autorisés d'un bot Manager")
      .addIntegerOption(botOption))
    .addSubcommand(sc => sc
      .setName('definir')
      .setDescription("Définir les bots qu'un bot Manager peut donner")
      .addIntegerOption(botOption)
      .addStringOption(o => o
        .setName('produits')
        .setDescription('Noms séparés par des virgules, ou "tous" / "aucun"')
        .setRequired(true)
        .setMaxLength(500))),

  autocomplete: i => {
    const q = String(i.options.getFocused() || '').toLowerCase();
    const list = managers()
      .filter(s => `${s.id} ${s.name ?? ''} ${s.ownerId}`.toLowerCase().includes(q))
      .slice(0, 25)
      .map(s => ({
        name: `#${s.id} · ${s.name ?? 'Non setup'} · ${s.ownerId} · ${(s.allowedProducts || []).length} bot(s)`.slice(0, 100),
        value: s.id
      }));
    return i.respond(list);
  },

  mgr_list: (i, page) => (config.ownerIds.includes(i.user.id) ? i.update(v2(listPage(page))) : i.reply(v2eph([text('Réservé aux owners.')]))),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) {
      return i.reply(v2([text('Cette commande est réservée aux owners.')]));
    }
    const sub = i.options.getSubcommand(true);

    if (sub === 'liste') return i.reply(v2(listPage()));

    const id = i.options.getInteger('bot', true);
    const target = managers().find(s => s.id === id);
    if (!target) {
      return i.reply(v2([text('Bot Manager introuvable. Utilise `/manager liste` pour voir les numéros.')]));
    }
    const available = productNames();

    if (sub === 'voir') {
      return i.reply(v2([
        text(`## Manager n°${target.id}`),
        sep(),
        text(
          `**Bot :** ${target.name ?? 'Non setup'}\n` +
          `**Propriétaire :** <@${target.ownerId}> (\`${target.ownerId}\`)\n` +
          `**Bots autorisés :** ${allowedLabel(target.allowedProducts)}\n` +
          `**Bots disponibles :** ${available.length ? available.join(', ') : 'aucun'}`
        ),
        sep(),
        text("Définir les accès : `/manager definir bot:" + target.id + " produits:<noms | tous | aucun>`")
      ]));
    }

    if (sub === 'definir') {
      const raw = i.options.getString('produits', true).trim();
      let chosen;
      if (/^(aucun|none|vide)$/i.test(raw)) {
        chosen = [];
      } else if (/^(tous|all|\*)$/i.test(raw)) {
        chosen = available;
      } else {
        const byLower = new Map(available.map(n => [n.toLowerCase(), n]));
        // Un nom peut contenir un espace (Voice Master) : on ne coupe aux espaces que ce qui n'est pas déjà un nom connu.
        const parts = [...new Set(raw.split(',').map(x => x.trim()).flatMap(x => byLower.has(x.toLowerCase()) ? [x] : x.split(/\s+/)).filter(Boolean))];
        const unknown = parts.filter(p => !byLower.has(p.toLowerCase()));
        if (unknown.length) {
          return i.reply(v2([
            text('## Bots introuvables'),
            sep(),
            text(`Noms inconnus : ${unknown.join(', ')}.\n**Bots disponibles :** ${available.length ? available.join(', ') : 'aucun'}`)
          ]));
        }
        chosen = parts.map(p => byLower.get(p.toLowerCase()));
      }
      await i.deferReply(); // le redémarrage prend souvent plus de 3 secondes
      target.allowedProducts = chosen;
      save();

      let note;
      const active = target.token && !target.suspended && !target.expired && target.disabled !== true;
      if (active) {
        const r = await runner.start(target);
        note = r.ok
          ? 'Le bot Manager a redémarré avec les nouveaux accès.'
          : `Accès enregistrés, mais le bot Manager n'a pas pu redémarrer : ${r.error}`;
      } else {
        try { runner.writeConfig(target); } catch {}
        note = 'Les accès seront appliqués au prochain démarrage du bot Manager.';
      }
      return i.editReply(v2([
        text('## Accès du manager mis à jour'),
        sep(),
        text(`**Manager :** n°${target.id}${target.name ? ` (${target.name})` : ''}\n**Propriétaire :** <@${target.ownerId}>\n**Bots autorisés :** ${allowedLabel(chosen)}\n\n${note}`)
      ]));
    }
  }
};
