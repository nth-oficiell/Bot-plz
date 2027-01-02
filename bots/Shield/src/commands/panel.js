const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder, ChannelType,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const db = require('../utils/db');
const MODS = require('../settings/modules');
const { box, text, sep, footer, payload, ephemeral, errorPayload, btn, moduleSelect, e, thresholdLabel, sanctionLabel } = require('../utils/ui');

function homeView(guild, uid) {
  const g = db.guild(guild.id);
  const c = box();
  text(c, `## ${e('protection')}Panneau de protection\nChoisis un module à configurer ou à modifier.`);
  sep(c);
  text(c, Object.entries(MODS).map(([id, d]) => {
    const m = g.modules[id];
    return `${e(m.enabled ? 'on' : 'off')}**${d.label}** · ${thresholdLabel(m)}${m.enabled ? '' : ' · désactivé'}`;
  }).join('\n'));
  sep(c);
  text(c, `${e('log')}**Salon de logs :** ${g.logChannel ? `<#${g.logChannel}>` : 'non défini'}`);
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleSelect(`panel:sel:${uid}`, 'Choisir un module à configurer', (id) => `${thresholdLabel(g.modules[id])} · ${g.modules[id].enabled ? 'actif' : 'désactivé'}`)));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder().setCustomId(`panel:log:${uid}`).setChannelTypes(ChannelType.GuildText).setPlaceholder('Définir le salon de logs')));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(btn(`secur:home:${uid}`, 'Protections du serveur', ButtonStyle.Secondary, 'protection')));
  return payload(footer(c));
}

function moduleView(guild, uid, id) {
  const g = db.guild(guild.id);
  const d = MODS[id], m = g.modules[id];
  const c = box(m.enabled ? 0x57f287 : 0x747f8d);
  text(c, `## ${e(id)}${d.label}\n${d.desc}`);
  sep(c);
  text(c, [
    `**État :** ${m.enabled ? 'Actif' : 'Désactivé'}`,
    `**Seuil :** ${thresholdLabel(m)}`,
    `**Sanction :** ${sanctionLabel(m.punishment)}${d.solo ? '' : ' · sans sanction seul'}`,
    `-# La sanction se choisit avec /config`,
  ].join('\n'));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    btn(`panel:tog:${uid}:${id}`, m.enabled ? 'Désactiver' : 'Activer', m.enabled ? ButtonStyle.Danger : ButtonStyle.Success, m.enabled ? 'off' : 'on'),
    btn(`panel:thr:${uid}:${id}`, 'Modifier le seuil', ButtonStyle.Primary, id),
    btn(`panel:home:${uid}`, 'Retour', ButtonStyle.Secondary, 'back'),
  ));
  return payload(footer(c));
}


module.exports = {
  name: 'panel',
  description: 'Modules, seuils, sanctions et salons de logs',
  access: 'protection',
  args: [],
  async run(ctx) { return ctx.reply(homeView(ctx.guild, ctx.user.id)); },

  handler: {
    ns: 'panel',
    async handle(i, [action, uid, id]) {
      if (i.user.id !== uid) return i.reply(ephemeral(errorPayload("Ce panneau ne t'appartient pas, lance la commande toi-même.")));
      const g = db.guild(i.guild.id);

      if (action === 'sel') return i.update(moduleView(i.guild, uid, i.values[0]));
      if (action === 'home') return i.update(homeView(i.guild, uid));
      if (action === 'log') { g.logChannel = i.values[0]; db.save(); return i.update(homeView(i.guild, uid)); }
      if (action === 'tog') { g.modules[id].enabled = !g.modules[id].enabled; db.save(); return i.update(moduleView(i.guild, uid, id)); }

      if (action === 'thr') {
        const m = g.modules[id];
        const modal = new ModalBuilder().setCustomId(`panel:thrm:${uid}:${id}`).setTitle(`Seuil · ${MODS[id].label}`.slice(0, 45));
        modal.addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('count').setLabel(m.seconds == null ? 'Nombre de répétitions' : 'Nombre de messages / actions').setStyle(TextInputStyle.Short).setValue(String(m.count)).setRequired(true)));
        if (m.seconds != null) {
          modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('seconds').setLabel('Fenêtre en secondes').setStyle(TextInputStyle.Short).setValue(String(m.seconds)).setRequired(true)));
        }
        return i.showModal(modal);
      }

      if (action === 'thrm') {
        const m = g.modules[id];
        const count = parseInt(i.fields.getTextInputValue('count'), 10);
        const secondsRaw = m.seconds == null ? null : parseInt(i.fields.getTextInputValue('seconds'), 10);
        const max = id === 'chars' ? 500 : 100;
        if (!Number.isInteger(count) || count < 2 || count > max || (secondsRaw !== null && (!Number.isInteger(secondsRaw) || secondsRaw < 1 || secondsRaw > 3600))) {
          return i.reply(ephemeral(errorPayload(`Valeurs invalides : nombre entre 2 et ${max}${m.seconds == null ? '' : ', fenêtre entre 1 et 3600 secondes'}.`)));
        }
        m.count = count;
        if (secondsRaw !== null) m.seconds = secondsRaw;
        db.save();
        return i.isFromMessage() ? i.update(moduleView(i.guild, uid, id)) : i.reply(moduleView(i.guild, uid, id));
      }
    },
  },
};
