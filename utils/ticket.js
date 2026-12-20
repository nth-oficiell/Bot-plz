const {
  ChannelType, PermissionFlagsBits: P, StringSelectMenuBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle, MessageFlags
} = require('discord.js');
const config = require('../config');
const { data, save } = require('./db');
const { text, sep, row, box, v2eph } = require('./ui');

const ACCENT = 0x5865f2;
const brand = () => config.brand || 'NexStudio';
const maxOpen = () => config.ticket?.maxOpenPerUser ?? 1;

const TYPES = { bug: { label: 'Bug', slug: 'bug' }, suggestion: { label: 'Suggestion', slug: 'suggestion' } };

const DEFAULT_FAQ = {
  reports:
    "**Reports**\nUn report sert à signaler un bug ou un problème rencontré avec un bot ou avec " + "NexStudio.\n" +
    "Cliquez sur **Signaler un bug**, décrivez le problème (ce qui s'est passé, ce que vous attendiez) et un membre du staff vous répondra dans votre ticket.",
  suggestions:
    "**Suggestions**\nUne idée pour améliorer nos bots ou nos services ?\n" +
    "Cliquez sur **Proposer une suggestion**, expliquez votre idée en détail. Vérifiez d'abord qu'une idée similaire n'existe pas déjà.",
  bot:
    "**Mon bot**\n" +
    "- Pour démarrer votre bot : faites `/changetoken`, choisissez le bot non setup puis collez le token.\n" +
    "- Retrouvez et gérez vos bots avec `/mybots`.\n" +
    "- Pour renouveler un abonnement : `/renewbot`.\n" +
    "- Votre compte Discord est banni : `/recupbot` avec votre code de récupération.\n" +
    "Si le problème persiste, ouvrez un ticket avec **Signaler un bug**."
};
const faq = () => ({ ...DEFAULT_FAQ, ...(config.ticket?.faq || {}) });

const withAccent = (parts, extra = {}) => ({
  components: [box(parts).setAccentColor(ACCENT)],
  flags: MessageFlags.IsComponentsV2,
  ...extra
});

function supportPanel() {
  const select = new StringSelectMenuBuilder()
    .setCustomId('ticket_help')
    .setPlaceholder('Choisissez une aide...')
    .addOptions(
      { label: "J'ai des questions par rapport aux reports ?", value: 'reports' },
      { label: "J'ai des questions par rapport aux suggestions ?", value: 'suggestions' },
      { label: "J'ai des questions par rapport à mon bot ?", value: 'bot' }
    );
  const btn = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
  return withAccent([
    text(`## Centre de support ${brand()}`),
    sep(),
    text('Bienvenue dans le **Support Center**.\nChoisissez le type de demande ou consultez notre FAQ ci-dessous.'),
    sep(),
    text('## Aide'),
    row(select),
    sep(),
    text("## Effectuer une action\n> - Avant de signaler un bug, vérifiez qu'il n'a pas déjà été rapporté.\n> - Avant de suggérer, vérifiez qu'une idée similaire n'existe pas déjà."),
    row(btn('ticket_open:bug', 'Signaler un bug')),
    row(btn('ticket_open:suggestion', 'Proposer une suggestion')),
    sep(),
    text('-# Soyez clair, précis et structuré. Plus votre demande est détaillée, plus elle sera traitée rapidement.')
  ]);
}

const helpAnswer = key => v2eph([text(faq()[key] || 'Aucune information disponible.')]);

function ticketModal(type) {
  const bug = type === 'bug';
  const input = (id, style, max, required = true) =>
    new TextInputBuilder().setCustomId(id).setStyle(style).setRequired(required).setMaxLength(max);
  const m = new ModalBuilder()
    .setCustomId(`ticket_modal:${type}`)
    .setTitle(bug ? 'Signaler un bug' : 'Proposer une suggestion')
    .addLabelComponents(
      new LabelBuilder().setLabel(bug ? 'Résumé du bug' : 'Titre de la suggestion').setTextInputComponent(input('title', TextInputStyle.Short, 100)),
      new LabelBuilder().setLabel(bug ? 'Description détaillée' : 'Détails de la suggestion').setTextInputComponent(input('details', TextInputStyle.Paragraph, 1000))
    );
  if (bug) {
    m.addLabelComponents(
      new LabelBuilder().setLabel('Numéro du bot concerné (optionnel)').setTextInputComponent(input('bot', TextInputStyle.Short, 10, false))
    );
  }
  return m;
}

function ticketView(t) {
  const bug = t.type === 'bug';
  const f = t.fields || {};
  return [
    text(`## Ticket ${t.id} - ${TYPES[t.type].label}`),
    text(`-# ${config.staffRoleId ? `<@&${config.staffRoleId}> ` : ''}<@${t.userId}>`),
    sep(),
    text(
      `**Auteur :** <@${t.userId}>\n**Type :** ${TYPES[t.type].label}\n**${bug ? 'Résumé' : 'Titre'} :** ${f.title}` +
      `${f.bot ? `\n**Bot concerné :** n°${f.bot}` : ''}\n\n**${bug ? 'Description' : 'Détails'} :**\n${f.details}`
    ),
    t.claimedBy ? text(`Pris en charge par <@${t.claimedBy}>.`) : null,
    sep(),
    row(
      new ButtonBuilder().setCustomId('ticket_close').setLabel('Fermer le ticket').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('ticket_claim').setLabel('Prendre en charge').setStyle(ButtonStyle.Secondary).setDisabled(!!t.claimedBy)
    )
  ];
}

async function createTicket(i, type, fields) {
  const guild = i.guild;
  const catId = data.settings?.[guild.id]?.ticketCategory;
  const category = catId ? (guild.channels.cache.get(catId) ?? await guild.channels.fetch(catId).catch(() => null)) : null;
  if (!category) return { error: "Le système de tickets n'est pas encore configuré. Un membre du staff doit utiliser `/setcategorie`." };

  const open = Object.entries(data.tickets).filter(([id, t]) => t.guildId === guild.id && t.userId === i.user.id && guild.channels.cache.has(id));
  if (open.length >= maxOpen()) return { error: `Vous avez déjà un ticket ouvert : <#${open[0][0]}>.` };

  // Le numero n'est valide qu'une fois le salon cree : pas de trou ni d'ecriture en cas d'echec.
  const nextCounter = (data.ticketCounter || 0) + 1;
  const id = String(nextCounter).padStart(4, '0');
  const view = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
  const overwrites = [
    { id: guild.id, deny: [P.ViewChannel] },
    { id: i.user.id, allow: view },
    { id: i.client.user.id, allow: [...view, P.ManageChannels, P.ManageMessages] }
  ];
  if (config.staffRoleId) overwrites.push({ id: config.staffRoleId, allow: [...view, P.ManageMessages] });

  let channel;
  try {
    channel = await guild.channels.create({
      name: `${TYPES[type].slug}-${id}`,
      type: ChannelType.GuildText,
      parent: category.id,
      permissionOverwrites: overwrites,
      topic: `Ticket ${id} - ${TYPES[type].label} - ${i.user.username} (${i.user.id})`
    });
  } catch (e) {
    return { error: e.code === 50013 ? "Je n'ai pas la permission de créer un salon dans cette catégorie (permission **Gérer les salons** manquante)." : `Impossible de créer le ticket (${e.message}).` };
  }

  data.ticketCounter = nextCounter;
  const t = { id, guildId: guild.id, userId: i.user.id, type, createdAt: Date.now(), fields, claimedBy: null };
  data.tickets[channel.id] = t;
  save();
  await channel.send({
    ...withAccent(ticketView(t)),
    allowedMentions: { users: [i.user.id], roles: config.staffRoleId ? [config.staffRoleId] : [] }
  }).catch(() => {});
  return { channel };
}

async function logClosed(client, t, by) {
  const logId = config.channels?.ticketLogs;
  if (!logId) return;
  try {
    const ch = client.channels.cache.get(logId) ?? await client.channels.fetch(logId);
    await ch.send({
      ...withAccent([
        text(`## Ticket ${t.id} fermé`),
        sep(),
        text(`**Type :** ${TYPES[t.type].label}\n**Auteur :** <@${t.userId}>\n**Fermé par :** <@${by.id}>\n**Pris en charge par :** ${t.claimedBy ? `<@${t.claimedBy}>` : 'personne'}\n**Sujet :** ${t.fields?.title ?? ''}`)
      ]),
      allowedMentions: { parse: [] }
    });
  } catch {}
}

module.exports = { TYPES, supportPanel, helpAnswer, ticketModal, ticketView, createTicket, logClosed, withAccent };
