const {
  SectionBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, LabelBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder
} = require('discord.js');
const { data } = require('./db');
const { text, sep, row, ts } = require('./ui');
const runner = require('./runner');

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

  const parts = [text(`## Bots de ${user.username}\n-# Identifiant : ${user.id}`), sep()];
  if (!subs.length) parts.push(text('*Aucun abonnement actif. `/buybot` permet d’acheter un bot.*'));

  for (const s of subs.slice(page * per, page * per + per)) {
    parts.push(
      new SectionBuilder()
        .addTextDisplayComponents(text(`**${s.id})** ${s.name ?? '*à configurer*'}${s.suspended ? ' (suspendu)' : ''}, fin <t:${ts(s.expiresAt)}:R>\n-# ${s.product}${runner.retired(s.product) ? `, ${runner.RETIRED}` : ''}`))
        .setButtonAccessory(new ButtonBuilder().setCustomId(`bot_manage:${s.id}`).setLabel('Gérer').setStyle(ButtonStyle.Secondary))
    );
    parts.push(sep());
  }
  if (pages > 1) {
    parts.push(text(`-# Page ${page + 1} sur ${pages}`), row(
      new ButtonBuilder().setCustomId(`bot_page:${page - 1}:${user.id}`).setLabel('Précédent').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
      new ButtonBuilder().setCustomId(`bot_page:${page + 1}:${user.id}`).setLabel('Suivant').setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1)
    ));
  }
  return parts;
}

// D’abord le bot, son état et sa date de fin ; les actions sont dans un seul menu.
function buildManage(sub, note, foreign = false) {
  const st = sub.status || {};
  const gone = runner.retired(sub.product);
  const presence = PRESENCES[st.presence] ?? 'En ligne';
  const activity = st.text ? `${TYPES[st.type] ?? 'Joue à'} ${st.text}` : '*aucune*';
  const state = sub.suspended ? `suspendu${sub.suspendedReason ? ` (${sub.suspendedReason})` : ''}` : runner.isRunning(sub.id) ? 'en marche' : 'arrêté';
  const invite = sub.appId
    ? new ButtonBuilder().setLabel('Inviter').setStyle(ButtonStyle.Link).setURL(inviteUrl(sub))
    : new ButtonBuilder().setCustomId('bot_invite_na').setLabel('Inviter').setStyle(ButtonStyle.Secondary).setDisabled(true);

  const id = sub.id;
  const on = !gone && !sub.suspended, marche = runner.isRunning(sub.id);
  const actions = [
    on && !marche && ['start', 'Démarrer', 'Mettre le bot en marche'],
    on && marche && ['restart', 'Redémarrer', 'L’arrêter puis le relancer'],
    ['stop', 'Arrêter', 'Éteindre le bot'],
    !foreign && !gone && ['renew', 'Renouveler', 'Ajouter de la durée à l’abonnement'],
    ['status', 'Changer le statut', 'Texte, activité et présence'],
    !gone && ['token', 'Changer le token', 'Brancher un autre compte de bot'],
  ].filter(Boolean);
  return [
    new SectionBuilder()
      .addTextDisplayComponents(text(`## ${sub.name ?? 'Bot à configurer'}\n-# ${slug(sub.product)}, numéro ${id}`))
      .setButtonAccessory(invite),
    sep(),
    text([
      `**État :** ${state}`,
      `**Fin de l’abonnement :** <t:${ts(sub.expiresAt)}:D>`,
      `-# <t:${ts(sub.expiresAt)}:R>, le ${dateFr(sub.expiresAt)}`,
      gone && `**${runner.RETIRED}** Ses données sont gardées.`,
      `**Activité :** ${activity}`,
      `**Présence :** ${presence}`,
    ].filter(Boolean).join('\n')),
    note ? text(`*${note}*`) : null,
    sep(),
    row(new StringSelectMenuBuilder().setCustomId(`bot_do:${id}`).setPlaceholder('Que veux-tu faire ?')
      .addOptions(actions.map(([value, label, description]) => ({ value, label, description })))),
    row(new ButtonBuilder().setCustomId(`bot_page:0:${sub.ownerId}`).setLabel('Retour').setStyle(ButtonStyle.Secondary)),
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
      new LabelBuilder().setLabel('Colle le token de ton bot').setTextInputComponent(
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
        .setDescription('Laisse vide pour garder le token actuel.')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('token').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(120)
        )
    );
}

module.exports = { buildMyBots, buildManage, statusModal, tokenModal, updateModal };
