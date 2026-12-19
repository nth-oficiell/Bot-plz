const { onInteraction } = require('../src/container');
const help = require('../src/help');
const panel = require('../src/panel');
const tickets = require('../src/tickets');
const ticketrun = require('../src/ticketrun');
const verify = require('../src/verify');
const suggestions = require('../src/suggestions');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
    const cid = interaction.customId || '';
    try {
      if (cid.startsWith('hlp_')) return await help.onInteraction(interaction);
      if (cid.startsWith('pnl_')) return await panel.onInteraction(interaction);
      if (cid.startsWith('tkb_')) return await tickets.onInteraction(interaction);
      if (cid.startsWith('tk_')) return await ticketrun.onInteraction(interaction);
      if (cid.startsWith('verify_')) return await verify.onInteraction(interaction);
      if (cid.startsWith('sgt_')) return await suggestions.onInteraction(interaction);
      await onInteraction(interaction);
    } catch (e) {
      console.error('[interaction]', e);
      try {
        const { payload, COLORS } = require('../src/core');
        const body = { ...payload({ title: 'Erreur', body: 'Une erreur est survenue.', color: COLORS.red, ephemeral: true }) };
        if (interaction.deferred || interaction.replied) await interaction.followUp(body).catch(() => {});
        else await interaction.reply(body).catch(() => {});
      } catch {}
    }
  }
};
