const {
  ActionRowBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const db = require('../utils/db');
const MODS = require('../settings/modules');
const { box, text, sep, payload, ephemeral, errorPayload, btn, moduleSelect, e, emo, sanctionLabel, parseDuration, durationInput, SANCTIONS, footer } = require('../utils/ui');

function homeView(guild, uid) {
  const g = db.guild(guild.id);
  const c = box();
  text(c, `## ${e('config')}Configuration Control Center\nChoisis un module pour définir la sanction appliquée : Derank, Kick, Ban ou Mute (avec durée).`);
  sep(c);
  text(c, Object.entries(MODS).map(([id, d]) => `${e(id)}**${d.label}** · ${sanctionLabel(g.modules[id].punishment)}`).join('\n'));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(
    moduleSelect(`cfg:sel:${uid}`, 'Choisir un module', (id) => `Sanction : ${sanctionLabel(g.modules[id].punishment)}`)));
  return payload(footer(c));
}

function moduleView(guild, uid, id) {
  const g = db.guild(guild.id);
  const p = g.modules[id].punishment;
  const c = box();
  text(c, `## ${e(id)}${MODS[id].label}`);
  sep(c);
  text(c, `**Sanction actuelle :** ${sanctionLabel(p)}${MODS[id].solo ? '' : '\n-# Ce module ne sanctionne jamais seul : il faut un deuxième signal concordant.'}`);
  const menu = new StringSelectMenuBuilder().setCustomId(`cfg:pun:${uid}:${id}`).setPlaceholder('Choisir la sanction');
  for (const [k, label] of Object.entries(SANCTIONS)) {
    const o = new StringSelectMenuOptionBuilder().setLabel(label).setValue(k).setDefault(p.type === k);
    if (k === 'mute') o.setDescription('Exclusion temporaire, la durée sera demandée');
    if (emo(k)) o.setEmoji(emo(k));
    menu.addOptions(o);
  }
  c.addActionRowComponents(new ActionRowBuilder().addComponents(menu));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(btn(`cfg:home:${uid}`, 'Retour', ButtonStyle.Secondary, 'back')));
  return payload(footer(c));
}

module.exports = {
  name: 'config',
  description: 'Configuration Control Center : sanction par module',
  access: 'protection',
  args: [],
  async run(ctx) { return ctx.reply(homeView(ctx.guild, ctx.user.id)); },

  handler: {
    ns: 'cfg',
    async handle(i, [action, uid, id]) {
      if (i.user.id !== uid) return i.reply(ephemeral(errorPayload("Ce panneau ne t'appartient pas, lance la commande toi-même.")));
      const g = db.guild(i.guild.id);

      if (action === 'sel') return i.update(moduleView(i.guild, uid, i.values[0]));
      if (action === 'home') return i.update(homeView(i.guild, uid));

      if (action === 'pun') {
        const type = i.values[0];
        if (type === 'mute') {
          const cur = g.modules[id].punishment;
          const modal = new ModalBuilder().setCustomId(`cfg:dur:${uid}:${id}`).setTitle(`Mute · ${MODS[id].label}`.slice(0, 45));
          modal.addComponents(new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('duration').setLabel('Durée (ex : 30m, 1h, 2d)').setStyle(TextInputStyle.Short)
              .setValue(cur.type === 'mute' ? durationInput(cur.duration) : '1h').setRequired(true)));
          return i.showModal(modal);
        }
        g.modules[id].punishment = { type };
        db.save();
        return i.update(moduleView(i.guild, uid, id));
      }

      if (action === 'dur') {
        const ms = parseDuration(i.fields.getTextInputValue('duration'));
        if (!ms) return i.reply(ephemeral(errorPayload('Durée invalide. Exemples : 30m, 1h, 2d (maximum 28 jours).')));
        g.modules[id].punishment = { type: 'mute', duration: ms };
        db.save();
        return i.isFromMessage() ? i.update(moduleView(i.guild, uid, id)) : i.reply(moduleView(i.guild, uid, id));
      }
    },
  },
};
