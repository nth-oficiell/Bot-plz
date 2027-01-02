const { onInteraction } = require('../src/container');
const help = require('../src/help');
const panel = require('../src/panel');
const tickets = require('../src/tickets');
const ticketrun = require('../src/ticketrun');
const verify = require('../src/verify');
const suggestions = require('../src/suggestions');
const permissions = require('../src/permissions');
const giveaway = require('../src/giveaway');
const antiraid = require('../src/antiraid');
const prison = require('../src/prison');
const tempvoice = require('../src/tempvoice');
const compteur = require('../src/compteur');
const salonsroles = require('../src/salonsroles');
const embedbuilder = require('../src/embedbuilder');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
    const cid = interaction.customId || '';
    try {
      if (cid.startsWith('hlp_')) return await help.onInteraction(interaction);
      if (cid.startsWith('lst:')) return await require('../src/pages').onInteraction(interaction);
      if (cid.startsWith('pnl_')) return await panel.onInteraction(interaction);
      if (cid.startsWith('tkb_')) return await tickets.onInteraction(interaction);
      if (cid.startsWith('tk_')) return await ticketrun.onInteraction(interaction);
      if (cid.startsWith('verify_')) return await verify.onInteraction(interaction);
      if (cid.startsWith('sgt_')) return await suggestions.onInteraction(interaction);
      if (cid.startsWith('pb_')) return await permissions.onOthers(interaction);
      if (cid.startsWith('pm_')) return await permissions.onInteraction(interaction);
      if (cid.startsWith('gw_')) return await giveaway.onInteraction(interaction);
      if (cid.startsWith('ar_')) return await antiraid.onInteraction(interaction);
      if (cid.startsWith('pr_')) return await prison.onInteraction(interaction);
      if (cid.startsWith('tv_')) return await tempvoice.onInteraction(interaction);
      if (cid.startsWith('cpt_')) return await compteur.onInteraction(interaction);
      if (cid.startsWith('er_')) return await salonsroles.onInteraction(interaction);
      if (cid.startsWith('emb_')) return await embedbuilder.onInteraction(interaction);
      await onInteraction(interaction);
    } catch (e) {
      console.error('[interaction]', e);
      try {
        const { payload, COLORS } = require('../src/core');
        const body = { ...payload({ title: 'Erreur', body: globalThis.__glowWhy?.(e) || 'Une erreur est survenue.', color: COLORS.red, ephemeral: true }) };
        if (interaction.deferred || interaction.replied) await interaction.followUp(body).catch(() => {});
        else await interaction.reply(body).catch(() => {});
      } catch {}
    }
  }
};
