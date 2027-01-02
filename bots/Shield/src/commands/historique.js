const { ActionRowBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const MODS = require('../settings/modules');
const history = require('../utils/history');
const { LABELS } = require('../settings/protections');
const { box, text, sep, payload, ephemeral, errorPayload, btn, e, footer } = require('../utils/ui');

const PER_PAGE = 10;
const when = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;
const label = (x) => MODS[x.module]?.label || LABELS[x.module] || x.module;

function view(guild, memberId = null) {
  const all = history.list(guild.id).filter((x) => !memberId || x.uid === memberId).slice().reverse();
  const rows = all.slice(0, PER_PAGE);
  const c = box();
  text(c, `## ${e('scan')}Historique des sanctions\n${memberId ? `<@${memberId}> · ` : ''}**${all.length}** sanction${all.length > 1 ? 's' : ''} gardée${all.length > 1 ? 's' : ''}`);
  sep(c);
  text(c, rows.length ? rows.map((x) => [
    `**<@${x.uid}>** · ${x.result} · ${when(x.at)}`,
    `-# └ ${label(x)} : ${x.detail}${x.undoneBy ? ` · annulée par <@${x.undoneBy}>` : ''}`,
  ].join('\n')).join('\n') : 'Aucune sanction donnée par Shield pour le moment.');
  const free = rows.filter(history.canUndo);
  if (free.length) {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
      .setCustomId(`hist:pick:${memberId || ''}`).setPlaceholder('Annuler une sanction')
      .addOptions(free.map((x) => ({
        label: `${guild.members.cache.get(x.uid)?.user.username || x.uid} · ${x.result}`.slice(0, 100),
        description: `${label(x)} : ${x.detail}`.slice(0, 100), value: x.id,
      })))));
  }
  return payload(footer(c));
}

// Message du salon de logs : mêmes lignes, avec un bouton pour corriger une erreur.
function log(entry, extra = null) {
  const c = box();
  text(c, `## Sanction · ${label(entry)}`);
  sep(c);
  text(c, [`**Membre :** <@${entry.uid}> (${entry.uid})`, `**Module :** ${label(entry)}`, `**Détail :** ${entry.detail}`, entry.channel && `**Salon :** <#${entry.channel}>`, `**Sanction :** ${entry.result}`, extra].filter(Boolean).join('\n'));
  if (history.canUndo(entry)) c.addActionRowComponents(new ActionRowBuilder().addComponents(btn(`hist:undo:${entry.id}`, 'Annuler la sanction', ButtonStyle.Secondary)));
  return payload(footer(c));
}

module.exports = {
  name: 'historique',
  description: 'Dernières sanctions de Shield, avec de quoi les annuler',
  access: 'protection',
  args: [{ name: 'membre', type: 'user', description: 'Un seul membre (vide = tous)' }],
  view, log,
  async run(ctx) { return ctx.reply(view(ctx.guild, ctx.args.membre?.id)); },

  handler: {
    ns: 'hist',
    async handle(i, [action, ref]) {
      const id = action === 'pick' ? i.values?.[0] : ref;
      const refused = await history.undo(i.guild, id, i.user.id);
      if (refused) return i.reply(ephemeral(errorPayload(refused)));
      if (action === 'pick') return i.update(view(i.guild, ref || null));
      return i.update(log(history.find(i.guild.id, id), `**Annulée par :** <@${i.user.id}>`));
    },
  },
};
