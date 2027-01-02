const { SlashCommandBuilder } = require('discord.js');
const config = require('../config');
const { text, sep, v2e, v2eph } = require('../utils/ui');
const ia = require('../utils/ia');

const HOW = [
  '**Pour la régler :** sur le site, page « Manager », partie « IA ».',
  '- **FreeLLMAPI :** l’adresse de ton installation (`http://ip:3001/v1`) et ta clé `freellmapi-…`.',
  '- **Groq :** seulement ta clé `gsk_…`, je trouve l’adresse tout seul. Elle se crée sur console.groq.com, « API Keys ».',
  'N’envoie jamais ta clé dans un salon.',
].join('\n');

// L'IA des bots Gestion (réponses aux mentions, +setupall) : dit si elle répond.
module.exports = {
  data: new SlashCommandBuilder().setName('ia').setDescription('Vérifier l’IA des bots Gestion (owners)'),
  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
    if (!ia.ready()) return i.reply(v2eph([text('## IA'), sep(), text('Aucune IA n’est réglée. `+setupall` marche quand même, en reconnaissant les salons par leurs noms. Un bot Gestion mentionné donne seulement son préfixe.'), sep(), text(HOW)]));
    await i.deferReply({ ephemeral: true });
    let body;
    try { const r = await ia.test(); body = `Elle répond bien.\n**Service :** ${r.host}\n**Modèle :** ${r.model}\n**Temps :** ${(r.ms / 1000).toFixed(1).replace('.', ',')} s`; } catch (e) {
      body = `Elle ne marche pas : ${e.ia ? e.message : 'erreur inconnue.'}`;
      if (!e.ia) console.error('[ia]', e.message);
      return i.editReply(v2e([text('## IA'), sep(), text(body), sep(), text(HOW)]));
    }
    return i.editReply(v2e([text('## IA'), sep(), text(body)]));
  }
};
