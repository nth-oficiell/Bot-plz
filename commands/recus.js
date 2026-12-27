const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const config = require('../config');
const { data } = require('../utils/db');
const rewards = require('../utils/rewards');
const { text, sep, file, v2eph } = require('../utils/ui');

// Retélécharger ses reçus PDF (les 5 derniers achats acceptés).
module.exports = {
  data: new SlashCommandBuilder().setName('recus').setDescription('Recevoir à nouveau les reçus PDF de tes derniers achats'),
  execute: async i => {
    const orders = (data.orders || [])
      .filter(o => String(o.userId) === i.user.id && o.status === 'accepted')
      .sort((a, b) => (b.acceptedAt || b.createdAt || 0) - (a.acceptedAt || a.createdAt || 0)).slice(0, 5);
    if (!orders.length) return i.reply(v2eph([text('Tu n’as encore aucun achat accepté.')]));
    const files = orders.map(o => {
      const granted = (data.subs || []).filter(s => s.orderId === o.id || (o.items || []).some(it => it.renewSubId === s.id)).map(sub => ({ sub }));
      return new AttachmentBuilder(rewards.receipt(o, granted, config.brand || 'Glow Bots'), { name: `recu-${o.id}.pdf` });
    });
    return i.reply({ ...v2eph([text(files.length > 1 ? `## Tes ${files.length} derniers reçus` : '## Ton reçu'), sep(), ...files.map(f => file(f.name))]), files });
  },
};
