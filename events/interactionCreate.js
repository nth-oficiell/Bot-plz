const { Events } = require('discord.js');
const { text, v2eph } = require('../utils/ui');
const { track } = require('../utils/db');
const handlers = {
  ...require('../handlers/shop'),
  ...require('../handlers/bots'),
  ...require('../handlers/ticket'),
  ...require('../handlers/status'),
  ...require('../handlers/support'),
  ...require('../handlers/gifts'),
  ...require('../handlers/catalogue'),
  // Bouton « Mettre à jour » sous une annonce du salon GitHub.
  gh_sync: i => require('../utils/sync').reply(i, 'Bouton Mettre à jour'),
  // Pages de /manager liste.
  mgr_list: (i, page) => require('../commands/manager').mgr_list(i, page),
  // Formulaire de /maj.
  maj_form: (i, mode) => require('../utils/maj').submit(i, mode)
};

// Commandes qui agissent sur les bots ou la boutique : notées dans le salon /botlogs (jamais un token).
const LOGGED_COMMANDS = new Set(['suspend', 'unsuspend', 'recupbot', 'renewbot', 'restartall', 'sync', 'maj', 'delbot', 'bl', 'unbl', 'maintenance', 'calendrier', 'drop', 'coupon', 'botlogs']);
function logCommand(i) {
  try {
    const parts = [];
    const walk = opts => {
      for (const o of opts || []) {
        if (o.options) { parts.push(o.name); walk(o.options); continue; }
        if (/token/i.test(o.name)) continue;
        const v = o.type === 6 ? `<@${o.value}>` : o.type === 7 ? `<#${o.value}>` : o.type === 8 ? `<@&${o.value}>` : String(o.value).slice(0, 80);
        parts.push(`${o.name}:${v}`);
      }
    };
    walk(i.options?.data);
    require('../utils/botlog').log('command', { actor: i.user.id, lines: [`\`/${i.commandName}${parts.length ? ' ' + parts.join(' ') : ''}\``] });
  } catch {}
}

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
        if (c && LOGGED_COMMANDS.has(i.commandName)) logCommand(i);
        return;
      }
      if (i.isMessageComponent() || i.isModalSubmit()) {
        const [key, ...args] = i.customId.split(':');
        if (i.isMessageComponent() && OWNER_ONLY.test(key)) {
          const owner = i.message?.interactionMetadata?.user?.id ?? i.message?.interaction?.user?.id;
          if (owner && owner !== i.user.id) {
            return i.reply(v2eph([text("Ce panneau appartient à un autre membre. Utilise `/buybot` ou `/mybots` pour ouvrir le tien.")]));
          }
        }
        const h = handlers[key];
        if (h) await h(i, ...args);
      }
    } catch (e) {
      // Interaction expirée ou message supprimé : inutile de logger ou de répondre.
      if (isGone(e)) return;
      console.error(e);
      await require('../utils/explain').answer(i, e, { late: true });
    }
  }
};