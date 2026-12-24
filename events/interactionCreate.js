const { Events } = require('discord.js');
const { text, v2, v2e, v2eph } = require('../utils/ui');
const { track } = require('../utils/db');
const handlers = {
  ...require('../handlers/shop'),
  ...require('../handlers/bots'),
  ...require('../handlers/ticket'),
  ...require('../handlers/status'),
  ...require('../handlers/support'),
  ...require('../handlers/gifts')
};

const OWNER_ONLY = /^(cart_|pay_|order_paid$|bot_|renew_)/;
const GONE = new Set([10008, 10062, 40060]);
const isGone = e => GONE.has(e?.code) || /Unknown (Message|interaction)/i.test(String(e?.message || ''));

module.exports = {
  name: Events.InteractionCreate,
  async execute(i, client) {
    try {
      track(i.user);
      if (i.isAutocomplete()) {
        const c = client.commands.get(i.commandName);
        if (c?.autocomplete) await c.autocomplete(i);
        return;
      }
      if (i.isChatInputCommand()) {
        const c = client.commands.get(i.commandName);
        if (c) await c.execute(i, client);
        return;
      }
      if (i.isMessageComponent() || i.isModalSubmit()) {
        const [key, ...args] = i.customId.split(':');
        if (i.isMessageComponent() && OWNER_ONLY.test(key)) {
          const owner = i.message?.interactionMetadata?.user?.id ?? i.message?.interaction?.user?.id;
          if (owner && owner !== i.user.id) {
            return i.reply(v2eph([text("Ce panneau appartient à un autre membre. Utilisez `/buybot` ou `/mybots` pour ouvrir le vôtre.")]));
          }
        }
        const h = handlers[key];
        if (h) await h(i, ...args);
      }
    } catch (e) {
      // Interaction expirée ou message supprimé : inutile de logger ou de répondre.
      if (isGone(e)) return;
      console.error(e);
      const err = [text('Une erreur est survenue.')];
      try {
        if (i.deferred) await i.editReply(v2(err));
        else if (i.replied) await i.followUp(v2e(err));
        else await i.reply(v2e(err));
      } catch {}
    }
  }
};