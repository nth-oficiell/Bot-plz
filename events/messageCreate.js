const { Events } = require('discord.js');
const { data, save } = require('../utils/db');
const { text, sep, v2 } = require('../utils/ui');
const shop = require('../handlers/shop');
const op = require('../utils/op');

module.exports = {
  name: Events.MessageCreate,
  async execute(msg, client) {
    if (msg.author?.bot) return;
    if (await op.handleMessage(msg)) return;
    if (msg.guild) return;
    const att = msg.attachments.find(a => a.contentType?.startsWith('image/'));
    if (!att) return;
    const order = [...data.orders].reverse().find(o => o.userId === msg.author.id && o.status === 'awaiting_proof');
    if (!order) return;
    try {
      await shop._forwardProof(client, msg, att, order);
      await msg.channel.send(v2([
        text('## Preuve reçue'),
        sep(),
        text(`Votre preuve pour la commande \`${order.id}\` a été transmise à l'équipe. Vous recevrez un message dès qu'elle sera validée.`)
      ]));
    } catch (e) {
      console.error(e);
      order.status = 'awaiting_proof';
      save();
      await msg.channel.send(v2([text("Impossible de transmettre la preuve pour le moment. Réessayez plus tard.")])).catch(() => {});
    }
  }
};
