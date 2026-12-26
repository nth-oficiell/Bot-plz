const {
  SectionBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, LabelBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder
} = require('discord.js');
const config = require('../config');
const { data } = require('./db');
const { text, sep, row, ts } = require('./ui');
const runner = require('./runner');

const E = config.emojis;
const TYPES = { Playing: 'Joue à', Listening: 'Écoute', Watching: 'Regarde', Competing: 'Participe à' };
const PRESENCES = { online: 'En ligne', idle: 'Inactif', dnd: 'Ne pas déranger', invisible: 'Invisible' };

const slug = s => s.toLowerCase().replace(/\s+/g, '-');
const dateFr = ms => new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
const inviteUrl = sub => `https://discord.com/oauth2/authorize?client_id=${sub.appId}&scope=bot+applications.commands&permissions=8`;

function buildMyBots(user, page = 0) {
  const subs = data.subs.filter(s => s.ownerId === user.id && !s.expired).sort((a, b) => a.id - b.id);
  const per = 5;
  const pages = Math.max(1, Math.ceil(subs.length / per));
  page = Math.min(Math.max(page, 0), pages - 1);

  const parts = [text(`## ${E.title} Abonnement de ${user.username} (${user.id})`), sep()];
  if (!subs.length) parts.push(text('*Aucun abonnement actif. Utilisez `/buybot` pour acheter un bot.*'));

  for (const s of subs.slice(page * per, page * per + per)) {
    parts.push(
      new SectionBuilder()
        .addTextDisplayComponents(text(`**${s.id})** ${s.name ?? 'Non setup'} ${E.crown}${s.suspended ? ' *(suspendu)*' : ''} : <t:${ts(s.expiresAt)}:R>\n-# ${s.product}`))
        .setButtonAccessory(new ButtonBuilder().setCustomId(`bot_manage:${s.id}`).setEmoji(E.gear).setStyle(ButtonStyle.Secondary))
    );
    parts.push(sep());
  }
  if (pages > 1) {
    parts.push(row(
      new ButtonBuilder().setCustomId(`bot_page:${page - 1}:${user.id}`).setEmoji(E.back).setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
      new ButtonBuilder().setCustomId('bot_page_info').setLabel(`${page + 1}/${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
      new ButtonBuilder().setCustomId(`bot_page:${page + 1}:${user.id}`).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1)
    ));
  }
  return parts;
}

function buildManage(sub, note, foreign = false) {
  const st = sub.status || {};
  const running = runner.isRunning(sub.id);
  const activity = st.text ? `${TYPES[st.type] ?? 'Joue à'} ${st.text} (${PRESENCES[st.presence] ?? 'En ligne'})` : `Aucune (${PRESENCES[st.presence] ?? 'En ligne'})`;

  const invite = sub.appId
    ? new ButtonBuilder().setLabel('Inviter').setEmoji(E.invite).setStyle(ButtonStyle.Link).setURL(inviteUrl(sub))
    : new ButtonBuilder().setCustomId('bot_invite_na').setLabel('Inviter').setEmoji(E.invite).setStyle(ButtonStyle.Secondary).setDisabled(true);

  const id = sub.id;
  return [
    new SectionBuilder()
      .addTextDisplayComponents(text(`## ${E.title} Gestion d'abonnement : \`${id}\``))
      .setButtonAccessory(invite),
    sep(),
    text(
      `- **Bot :** ${sub.name ?? 'Non setup'}\n` +
      `- **Statut :** ${running ? E.on : E.off}\n` +
      (sub.suspended ? `- **Suspendu :** oui${sub.suspendedReason ? ` (${sub.suspendedReason})` : ''}\n` : '') +
      `- **Activité :** ${activity}\n` +
      `- **Type :** \`${slug(sub.product)}\`\n` +
      `- **Expiration :** <t:${ts(sub.expiresAt)}:R> (\`${dateFr(sub.expiresAt)}\`)`
    ),
    note ? text(`*${note}*`) : null,
    sep(),
    row(
      new ButtonBuilder().setCustomId(`bot_start:${id}`).setLabel('Démarrer').setEmoji(E.start).setStyle(ButtonStyle.Success).setDisabled(!!sub.suspended),
      new ButtonBuilder().setCustomId(`bot_restart:${id}`).setLabel('Redémarrer').setEmoji(E.restart).setStyle(ButtonStyle.Secondary).setDisabled(!!sub.suspended),
      new ButtonBuilder().setCustomId(`bot_stop:${id}`).setLabel('Arrêter').setEmoji(E.stop).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`bot_code:${id}`).setLabel('Code').setEmoji(E.link).setStyle(ButtonStyle.Secondary)
    ),
    sep(),
    row(
      new ButtonBuilder().setCustomId(`bot_page:0:${sub.ownerId}`).setLabel('Retour').setEmoji(E.back).setStyle(ButtonStyle.Secondary),
      ...(foreign ? [] : [
        new ButtonBuilder().setCustomId(`bot_cart:${id}`).setLabel('Panier').setEmoji(E.cart).setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`bot_renew:${id}`).setLabel('Renouveler').setEmoji(E.renew).setStyle(ButtonStyle.Secondary)
      ]),
      new ButtonBuilder().setCustomId(`bot_update:${id}`).setLabel('Mettre à jour').setEmoji(E.update).setStyle(ButtonStyle.Success)
    ),
    row(
      new ButtonBuilder().setCustomId(`bot_status:${id}`).setLabel('Changer le statut').setEmoji(E.status).setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(`bot_token:${id}`).setLabel('Changer le token').setEmoji(E.token).setStyle(ButtonStyle.Secondary)
    )
  ].filter(Boolean);
}

const optionsOf = (obj, cur) => Object.entries(obj).map(([value, label]) => ({ label, value, default: value === cur }));

function statusModal(sub) {
  const st = sub.status || {};
  return new ModalBuilder()
    .setCustomId(`bot_status_modal:${sub.id}`)
    .setTitle('Changer le statut du bot')
    .addLabelComponents(
      new LabelBuilder().setLabel('Texte du statut').setTextInputComponent(
        new TextInputBuilder().setCustomId('text').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(128).setValue(st.text || '')
      ),
      new LabelBuilder().setLabel("Type d'activité").setStringSelectMenuComponent(
        new StringSelectMenuBuilder().setCustomId('type').addOptions(optionsOf(TYPES, st.type || 'Playing'))
      ),
      new LabelBuilder().setLabel('Présence').setStringSelectMenuComponent(
        new StringSelectMenuBuilder().setCustomId('presence').addOptions(optionsOf(PRESENCES, st.presence || 'online'))
      )
    );
}

function tokenModal(subId) {
  return new ModalBuilder()
    .setCustomId(`bot_token_modal:${subId}`)
    .setTitle('Token du bot')
    .addLabelComponents(
      new LabelBuilder().setLabel('Collez le token de votre bot').setTextInputComponent(
        new TextInputBuilder().setCustomId('token').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(50).setMaxLength(120)
      )
    );
}

function updateModal(subId) {
  return new ModalBuilder()
    .setCustomId(`bot_update_modal:${subId}`)
    .setTitle('Mettre à jour le bot')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Nouveau token (optionnel)')
        .setDescription('Laissez vide pour garder le token actuel.')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('token').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(120)
        )
    );
}

module.exports = { buildMyBots, buildManage, statusModal, tokenModal, updateModal };
