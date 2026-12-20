const crypto = require('crypto');
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, StringSelectMenuOptionBuilder,
  ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, MessageFlags, PermissionFlagsBits,
} = require('discord.js');
const botconfig = require('./botconfig');
const optout = require('./optout');
const { ACCENT, td, sep, ContainerBuilder } = require('./ui');

// Un seul bot envoie, avec un delai normal entre chaque MP (pas de rotation de tokens).
const SEND_DELAY_MS = 2000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// pid -> etat du panel
const panels = new Map();

function canUse(message) {
  if (!message.guild || !message.member) return false;
  const cfg = botconfig.get();
  if (cfg.ownerId && message.author.id === cfg.ownerId) return true;
  return message.member.permissions?.has?.(PermissionFlagsBits.ManageGuild) === true;
}

function memberCount(g) {
  return Number.isFinite(g.memberCount) ? g.memberCount : (g.members?.cache?.size || 0);
}

function statusText(panel) {
  const s = panel.stats;
  const done = s.sent + s.failed;
  if (panel.sending) return `Envoi en cours... ${done}/${s.total} (reussis : ${s.sent} · echoues : ${s.failed})`;
  if (panel.finished) {
    const bits = [`${s.sent} envoye${s.sent > 1 ? 's' : ''}`, `${s.failed} echoue${s.failed > 1 ? 's' : ''}`];
    if (s.closed) bits.push(`dont ${s.closed} MP fermes`);
    if (s.skipped) bits.push(`${s.skipped} exclus ou bots`);
    return `Termine : ${bits.join(' · ')}${panel.stopped ? ' · arrete' : ''}.`;
  }
  if (panel.lastError) return `Erreur : ${panel.lastError}`;
  return 'Pret.';
}

function renderPayload(panel) {
  const client = panel.client;
  const guilds = [...client.guilds.cache.values()].sort((a, b) => memberCount(b) - memberCount(a));
  const selected = panel.serverId ? guilds.find(g => g.id === panel.serverId) : null;
  const text = String(panel.text || '');
  const preview = text
    ? text.slice(0, 900) + (text.length > 900 ? '…' : '')
    : '*Aucun texte defini. Clique sur « Modifier le texte ».*';
  const lines = [
    "Envoie un message prive a tous les membres d'un serveur (hors bots), sauf ceux qui ont refuse avec `.dm off`. Un seul bot envoie, avec un delai de 2 secondes entre chaque message.",
    '',
    `**Serveur :** ${selected ? `${selected.name} (${memberCount(selected)} membres)` : 'aucun (choisis dans la liste)'}`,
    panel.serverId && !selected ? '-# Le serveur choisi n\'est plus disponible.' : null,
    '',
    '**Texte du message :**',
    preview,
    '',
    `**Exclus (.dm off) :** ${optout.count()}`,
    `**Statut :** ${statusText(panel)}`,
    guilds.length > 25 ? `-# ${guilds.length} serveurs : les 25 plus gros sont dans la liste.` : null,
  ].filter(l => l !== null);

  const c = new ContainerBuilder()
    .setAccentColor(ACCENT)
    .addTextDisplayComponents(td('## Dmall'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td(lines.join('\n')))
    .addSeparatorComponents(sep())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`dm_text:${panel.pid}`)
        .setStyle(ButtonStyle.Secondary)
        .setLabel('Modifier le texte')
        .setDisabled(panel.sending),
      new ButtonBuilder()
        .setCustomId(`dm_start:${panel.pid}`)
        .setStyle(ButtonStyle.Success)
        .setLabel("Lancer l'envoi")
        .setDisabled(panel.sending),
      new ButtonBuilder()
        .setCustomId(`dm_stop:${panel.pid}`)
        .setStyle(ButtonStyle.Danger)
        .setLabel('Arrêter')
        .setDisabled(!panel.sending),
    ));

  const options = guilds.slice(0, 25).map((g) => {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel((g.name || 'Serveur').slice(0, 100))
      .setValue(g.id)
      .setDescription(`${memberCount(g)} membres`);
    if (g.id === panel.serverId) opt.setDefault(true);
    return opt;
  });
  if (options.length) {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_server:${panel.pid}`)
        .setPlaceholder('Choisir le serveur qui recevra les MP')
        .addOptions(options),
    ));
  } else {
    c.addActionRowComponents(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`dm_server:${panel.pid}`)
        .setPlaceholder('Aucun serveur disponible')
        .setDisabled(true)
        .addOptions({ label: 'Aucun serveur', value: 'none' }),
    ));
  }
  c.addSeparatorComponents(sep()).addTextDisplayComponents(td('-# © NexStudio'));

  return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

async function editPanel(panel) {
  if (!panel.message) return;
  panel.lastEdit = Date.now();
  try {
    await panel.message.edit(renderPayload(panel));
  } catch {}
}

async function openPanel(message, client) {
  if (!canUse(message)) {
    return message.channel.send({
      components: [new ContainerBuilder().setAccentColor(ACCENT)
        .addTextDisplayComponents(td('## Dmall'))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(td('Permission requise : **Gérer le serveur**.'))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(td('-# © NexStudio'))],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    }).catch(() => {});
  }
  const pid = crypto.randomBytes(6).toString('hex');
  const panel = {
    pid,
    client,
    userId: message.author.id,
    channelId: message.channel.id,
    message: null,
    text: '',
    serverId: '',
    sending: false,
    stopped: false,
    finished: false,
    lastError: null,
    stats: { total: 0, sent: 0, failed: 0, closed: 0, skipped: 0 },
    lastEdit: 0,
    delayMs: SEND_DELAY_MS,
  };
  panels.set(pid, panel);
  if (panels.size > 200) {
    const first = panels.keys().next().value;
    if (first !== pid) panels.delete(first);
  }
  try {
    panel.message = await message.channel.send(renderPayload(panel));
  } catch (e) {
    panels.delete(pid);
    console.error('[dmall] envoi du panel impossible :', e.message);
  }
  return panel;
}

async function launch(panel) {
  panel.sending = true;
  panel.stopped = false;
  panel.finished = false;
  panel.lastError = null;
  panel.stats = { total: 0, sent: 0, failed: 0, closed: 0, skipped: 0 };
  await editPanel(panel);
  try {
    const guild = panel.client.guilds.cache.get(panel.serverId);
    if (!guild) throw new Error('serveur introuvable (le bot a peut-etre ete retire)');
    let members;
    try {
      members = await guild.members.fetch();
    } catch {
      members = guild.members.cache;
    }
    const all = [...members.values()];
    const targets = all.filter(m => m.user && !m.user.bot && !optout.isOptedOut(m.user.id));
    panel.stats.total = targets.length;
    panel.stats.skipped = all.length - targets.length;
    await editPanel(panel);
    for (const m of targets) {
      if (panel.stopped) break;
      try {
        await m.user.send({ content: panel.text, allowedMentions: { parse: [] } });
        panel.stats.sent++;
      } catch (e) {
        panel.stats.failed++;
        if (Number(e?.code) === 50007 || /Cannot send messages to this user/i.test(String(e?.message))) panel.stats.closed++;
      }
      if (Date.now() - panel.lastEdit >= 5000) await editPanel(panel);
      if (panel.stopped) break;
      await sleep(panel.delayMs);
    }
  } catch (e) {
    panel.lastError = e?.message || 'envoi impossible';
  } finally {
    panel.sending = false;
    panel.finished = true;
    await editPanel(panel);
  }
}

function ephemeral(content) {
  return { content, flags: MessageFlags.Ephemeral };
}

async function onInteraction(interaction) {
  const id = interaction.customId || '';
  const pid = id.split(':')[1] || '';
  const panel = panels.get(pid);
  if (!panel) {
    return interaction.reply(ephemeral('Ce panel a expire. Relance la commande .dmall.')).catch(() => {});
  }
  if (interaction.user.id !== panel.userId) {
    return interaction.reply(ephemeral("Ce panel n'appartient pas a cet utilisateur.")).catch(() => {});
  }

  if (interaction.isModalSubmit() && id.startsWith('dm_text:')) {
    const value = String(interaction.fields.getTextInputValue('text') || '').trim().slice(0, 2000);
    if (!value) return interaction.reply(ephemeral('Le texte est vide.')).catch(() => {});
    panel.text = value;
    try {
      await interaction.deferUpdate();
    } catch {
      await interaction.reply(ephemeral('Texte enregistre.')).catch(() => {});
    }
    return editPanel(panel);
  }

  if (interaction.isStringSelectMenu() && id.startsWith('dm_server:')) {
    const value = interaction.values?.[0];
    if (value && value !== 'none') panel.serverId = value;
    return interaction.update(renderPayload(panel)).catch(() => {});
  }

  if (interaction.isButton()) {
    if (id.startsWith('dm_text:')) {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est deja en cours.')).catch(() => {});
      const input = new TextInputBuilder()
        .setCustomId('text')
        .setStyle(TextInputStyle.Paragraph)
        .setLabel('Texte envoye en message prive')
        .setRequired(true)
        .setMaxLength(2000);
      if (panel.text) input.setValue(panel.text);
      const modal = new ModalBuilder()
        .setCustomId(`dm_text:${panel.pid}`)
        .setTitle('Texte du message prive')
        .addLabelComponents(new LabelBuilder().setLabel('Texte envoye en message prive').setTextInputComponent(input));
      return interaction.showModal(modal);
    }
    if (id.startsWith('dm_start:')) {
      if (panel.sending) return interaction.reply(ephemeral('Un envoi est deja en cours.')).catch(() => {});
      if (!panel.text) return interaction.reply(ephemeral("Modifie d'abord le texte du message.")).catch(() => {});
      if (!panel.serverId) return interaction.reply(ephemeral("Choisis d'abord un serveur dans la liste.")).catch(() => {});
      await interaction.deferUpdate().catch(() => {});
      launch(panel).catch(e => console.error('[dmall]', e));
      return;
    }
    if (id.startsWith('dm_stop:')) {
      if (!panel.sending) return interaction.reply(ephemeral("Aucun envoi n'est en cours.")).catch(() => {});
      panel.stopped = true;
      return interaction.reply(ephemeral("Arret de l'envoi demande.")).catch(() => {});
    }
  }
}

module.exports = { SEND_DELAY_MS, panels, canUse, renderPayload, openPanel, launch, editPanel, onInteraction, memberCount };
