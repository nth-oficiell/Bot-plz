const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { data, save } = require('../utils/db');
const { text, sep, v2e } = require('../utils/ui');

const DEFAULT_MESSAGE = 'Les achats et renouvellements sont temporairement suspendus. Merci de réessayer plus tard.';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('maintenance')
    .setDescription('Activer ou désactiver la maintenance de la boutique (owners)')
    .addStringOption(o => o.setName('action').setDescription('Action à effectuer').setRequired(true)
      .addChoices({ name: 'Activer', value: 'on' }, { name: 'Désactiver', value: 'off' }, { name: 'Voir l\'état', value: 'etat' }))
    .addStringOption(o => o.setName('message').setDescription('Message affiché aux clients').setMaxLength(300)),

  execute: i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    data.maintenance ??= { enabled: false, message: '' };
    const action = i.options.getString('action');
    if (action === 'on') {
      const message = (i.options.getString('message') || '').trim() || DEFAULT_MESSAGE;
      if (!data.maintenance.enabled || data.maintenance.message !== message) {
        data.maintenance = { enabled: true, message, by: i.user.id, since: Date.now() };
        save();
      }
      return i.reply(v2e([
        text('## Maintenance activée'),
        sep(),
        text(`Les achats et renouvellements sont bloqués.\n**Message affiché :** ${message}`)
      ]));
    }
    if (action === 'off') {
      if (data.maintenance.enabled || data.maintenance.message) {
        data.maintenance = { enabled: false, message: '' };
        save();
      }
      return i.reply(v2e([text('## Maintenance désactivée'), sep(), text('Les achats et renouvellements sont de nouveau disponibles.')]));
    }
    const m = data.maintenance;
    return i.reply(v2e([
      text('## État de la maintenance'),
      sep(),
      text(m.enabled
        ? `**Statut :** active depuis <t:${Math.floor((m.since || Date.now()) / 1000)}:R>\n**Message :** ${m.message || DEFAULT_MESSAGE}`
        : '**Statut :** désactivée')
    ]));
  }
};
