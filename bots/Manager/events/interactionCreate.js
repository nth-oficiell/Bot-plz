const {
  Events, ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, MessageFlags
} = require('discord.js');
const botconfig = require('../src/botconfig');
const store = require('../src/store');
const runner = require('../src/runner');
const ui = require('../src/ui');

function tokenModal(subId) {
  return new ModalBuilder()
    .setCustomId(`mgr_token_modal:${subId}`)
    .setTitle('Token du bot')
    .addLabelComponents(
      new LabelBuilder().setLabel('Colle le token de ton bot').setTextInputComponent(
        new TextInputBuilder().setCustomId('token').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(50).setMaxLength(120)
      )
    );
}

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    try {
      if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return;
      const id = interaction.customId || '';
      if (!id.startsWith('mgr_')) return;

      if (id.startsWith('mgr_page:')) {
        const [, cmd, target, page] = id.split(':');
        if (cmd === 'bots' || cmd === 'mesbots') await require(`../commands/${cmd}`).page(interaction, target, page);
        return;
      }

      if (interaction.isStringSelectMenu() && id === 'mgr_token_select') {
        const sub = store.find(interaction.values?.[0]);
        if (!sub || sub.ownerId !== interaction.user.id) {
          return interaction.reply(ui.payload({ title: 'Accès refusé', color: ui.RED, body: "Ce bot ne t'appartient pas.", ephemeral: true }));
        }
        return interaction.showModal(tokenModal(sub.id));
      }

      if (interaction.isModalSubmit() && id.startsWith('mgr_token_modal:')) {
        const sub = store.find(id.split(':')[1]);
        if (!sub || sub.ownerId !== interaction.user.id) {
          return interaction.reply(ui.payload({ title: 'Accès refusé', color: ui.RED, body: "Ce bot ne t'appartient pas.", ephemeral: true }));
        }
        const token = String(interaction.fields.getTextInputValue('token') || '').trim();
        if (!token || /\s/.test(token)) {
          return interaction.reply(ui.payload({ title: 'Token invalide', color: ui.RED, body: 'Colle un token valide, sans espace.', ephemeral: true }));
        }
        if (token === botconfig.get().token || store.list().some(s => s.id !== sub.id && s.token === token)) {
          return interaction.reply(ui.payload({ title: 'Token refusé', color: ui.RED, body: 'Ce token est déjà utilisé.', ephemeral: true }));
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const old = sub.token;
        sub.token = token;
        sub.disabled = false;
        const r = await runner.start(sub);
        if (!r.ok) {
          sub.token = old;
          try { runner.writeConfig(sub); } catch {}
          if (old) runner.start(sub).catch(() => {});
          return interaction.editReply(ui.payload({ title: 'Échec', color: ui.RED, body: r.error || 'Impossible de démarrer le bot.', edit: true }));
        }
        store.save();
        return interaction.editReply(ui.payload({
          title: 'Token enregistré', color: ui.GREEN,
          body: `Le bot **${r.name || sub.name || sub.product}** (n°${sub.id}) est démarré.\n\nUtilise \`/mybot\` pour voir son abonnement et l'inviter.`,
          edit: true
        }));
      }
    } catch (e) {
      console.error('[manager] interaction :', e);
      if (!interaction.replied && !interaction.deferred) {
        interaction.reply(ui.payload({ title: 'Erreur', color: ui.RED, body: globalThis.__glowWhy?.(e) || 'Une erreur est survenue.', ephemeral: true })).catch(() => {});
      }
    }
  },
};
