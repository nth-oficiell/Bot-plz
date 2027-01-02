const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const { text, sep, v2, v2e } = require('../utils/ui');
const { brut } = require('../utils/decor');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('annonce')
    .setDescription('Envoyer une annonce aux clients ou dans ce salon (owners)')
    .addStringOption(o => o.setName('message').setDescription('Contenu de l\'annonce').setRequired(true).setMaxLength(1500))
    .addStringOption(o => o.setName('titre').setDescription('Titre de l\'annonce').setMaxLength(100))
    .addBooleanOption(o => o.setName('dm').setDescription('Envoyer en message privé aux clients (sinon dans ce salon)')),

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2e([text('Cette commande est réservée aux owners.')]));
    await i.deferReply();
    const message = i.options.getString('message').trim();
    const title = (i.options.getString('titre') || '').trim() || 'Annonce';
    const sendDm = i.options.getBoolean('dm') ?? true;
    const payload = {
      ...v2([text(`## ${title}`), sep(), text(message)]),
      allowedMentions: { parse: [] }
    };
    brut(payload.components[0]); // un texte d'owner part tel quel
    if (!sendDm) {
      try {
        await i.channel.send(payload);
        return i.editReply(v2([text(`Annonce envoyée dans <#${i.channelId}>.`)]));
      } catch (e) {
        return i.editReply(v2([text(`Impossible d'envoyer l'annonce : ${e.message}`)]));
      }
    }
    const now = Date.now();
    const ids = [...new Set(data.subs.filter(s => !s.expired && s.expiresAt > now).map(s => s.ownerId))];
    let sent = 0;
    const failed = [];
    for (const id of ids) {
      try {
        const u = await i.client.users.fetch(id);
        await u.send(payload);
        sent++;
      } catch {
        failed.push(id);
      }
    }
    return i.editReply(v2([
      text('## Annonce envoyée'),
      sep(),
      text(`**Destinataires :** ${ids.length} client(s)\n**Envoyée :** ${sent}\n**Échec :** ${failed.length}${failed.length ? `\n-# ${failed.slice(0, 10).map(id => `<@${id}>`).join(', ')}${failed.length > 10 ? ' …' : ''}` : ''}`)
    ]));
  }
};
