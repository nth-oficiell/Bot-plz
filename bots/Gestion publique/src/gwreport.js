// Signalement de giveaway : +gwsignal #salon-staff envoie le panneau dans ce salon.
// Le membre choisit un giveaway qu'il a gagné, explique dans un formulaire, puis un fil privé s'ouvre
// pour qu'il y mette ses preuves. Le staff est prévenu dans le salon choisi, avec « Traité » et « Rejeté ».
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder } = require('discord.js');
const ui = require('./ui');
const { brut, V2, modal, paragraph } = ui;
const store = require('./store');
const giveaway = require('./giveaway');

const KEY = 'gwreport';
const conf = gid => store.get(gid, KEY, { staff: null, n: 0 });
const secret = t => ({ components: [card(null, [t])], flags: V2 | MessageFlags.Ephemeral });
const NONE = { parse: [] };
// Mélanie a fait enlever les emojis de +gwsignal : le manager n'en ajoute pas.
const card = (...a) => brut(ui.card(...a));

// Panneau sans aucun emoji (demandé par Mélanie), même présentation que le reste.
function panel() {
  const { ContainerBuilder, td, sep } = ui;
  return brut(new ContainerBuilder())
    .addTextDisplayComponents(td('## Signalement de giveaway'))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('> Un giveaway vous semble louche ? Arnaque, gain jamais reçu, tirage douteux... Prévenez le staff.\n- Cliquez sur **Signaler un giveaway**\n- Choisissez le giveaway concerné (uniquement ceux que vous avez gagnés)\n- Expliquez la situation et joignez vos preuves'))
    .addActionRowComponents(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('gvr_open').setLabel('Signaler un giveaway').setStyle(ButtonStyle.Danger)))
    .addSeparatorComponents(sep())
    .addTextDisplayComponents(td('-# Tout abus du système de signalement pourra être sanctionné.'));
}

async function command(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply(secret('Il faut la permission « Gérer le serveur ».'));
  const staff = i.options.getChannel('salon');
  const c = conf(i.guildId);
  if (staff) c.staff = staff.id;
  if (!c.staff) return i.reply(secret('Donne le salon du staff où arrivent les signalements : `gwsignal #salon`.'));
  store.save();
  await i.channel.send({ components: [panel()], flags: V2, allowedMentions: NONE });
  if (typeof i.token === 'string') return i.reply(secret(`Panneau envoyé. Les signalements arriveront dans <#${c.staff}>.`));
}

const reported = (c, user, gw) => Object.values(c.reports || {}).some(r => r.user === user && r.gw === gw);
const won = (gid, uid) => giveaway.list(gid).filter(g => g.ended && g.winners?.includes(uid)).sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0)).slice(0, 25);

function staffCard(r, state) {
  const rows = state ? [] : [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`gvr_done:${r.n}`).setLabel('Traité').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`gvr_no:${r.n}`).setLabel('Rejeté').setStyle(ButtonStyle.Secondary))];
  return card(null, [
    `## Signalement de giveaway n°${r.n}`,
    `**Membre :** <@${r.user}>\n**Giveaway :** ${r.prize} (${r.link})\n**Organisé par :** <@${r.host}>${r.thread ? `\n**Fil des preuves :** <#${r.thread}>` : ''}`,
    `**Explication :**\n${r.text}`,
    state ? `-# ${state}` : null,
  ], rows);
}

async function onInteraction(i) {
  const [id, arg] = i.customId.split(':');
  const c = conf(i.guildId);

  if (id === 'gvr_open') {
    const list = won(i.guildId, i.user.id);
    if (!list.length) return i.reply(secret('Tu n’as gagné aucun giveaway sur ce serveur. Seuls les giveaways gagnés peuvent être signalés.'));
    return i.reply({ components: [card(null, ['## Signaler un giveaway', 'Choisis le giveaway concerné.'], [new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('gvr_pick').setPlaceholder('Giveaway gagné').addOptions(list.map(g => ({
        label: g.prize.slice(0, 100), value: g.id, description: `Terminé le ${new Date(g.endedAt || g.endAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}`,
      }))))])], flags: V2 | MessageFlags.Ephemeral });
  }

  if (id === 'gvr_pick') {
    const gw = giveaway.list(i.guildId).find(g => g.id === i.values[0]);
    if (!gw || !gw.winners?.includes(i.user.id)) return i.reply(secret('Ce giveaway n’est plus disponible.'));
    return i.showModal(modal(`gvr_send:${gw.id}`, 'Signaler un giveaway', [
      ['Explique la situation', paragraph('text', true, { min: 15, max: 1500, placeholder: 'Que s’est-il passé ? Gain jamais reçu, arnaque, tirage douteux…' })],
    ]));
  }

  if (id === 'gvr_send') {
    const gw = giveaway.list(i.guildId).find(g => g.id === arg);
    if (!gw || !gw.winners?.includes(i.user.id)) return i.reply(secret('Ce giveaway n’est plus disponible.'));
    const staff = i.guild.channels.cache.get(c.staff);
    if (!staff) return i.reply(secret('Le salon du staff n’est pas réglé. Préviens un administrateur.'));
    // Un seul signalement par personne et par giveaway.
    if (reported(c, i.user.id, gw.id)) return i.reply(secret('Tu as déjà signalé ce giveaway. Le staff a ton signalement.'));
    c.n = (c.n || 0) + 1;
    const r = { n: c.n, user: i.user.id, gw: gw.id, prize: gw.prize, host: gw.hostId, link: giveaway.link(gw), text: i.fields.getTextInputValue('text').trim(), thread: null, at: Date.now() };
    (c.reports ??= {})[r.n] = r; // noté avant d’attendre Discord : un double envoi ne passe pas deux fois
    await i.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
    // Fil privé pour les preuves.
    const th = i.channel?.threads ? await i.channel.threads.create({ name: `Signalement ${r.n} - ${i.user.username}`.slice(0, 90), type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 4320, reason: 'Signalement de giveaway' }).catch(() => null) : null;
    if (th) {
      r.thread = th.id;
      await th.members.add(i.user.id).catch(() => {});
      await th.send({ components: [card(null, ['## Tes preuves', `<@${i.user.id}>, envoie ici tes captures et tes preuves pour le signalement n°${r.n} (${gw.prize}). Le staff va regarder.`])], flags: V2, allowedMentions: { users: [i.user.id] } }).catch(() => {});
    }
    store.save();
    await staff.send({ components: [staffCard(r)], flags: V2, allowedMentions: NONE }).catch(() => {});
    return i.editReply({ components: [card(null, ['## Signalement envoyé', th ? `Le staff est prévenu. Mets tes preuves dans <#${th.id}>.` : 'Le staff est prévenu. Envoie tes preuves à un membre du staff.'])], flags: V2 });
  }

  if (id === 'gvr_done' || id === 'gvr_no') {
    if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return i.reply(secret('Réservé au staff.'));
    const r = c.reports?.[arg];
    if (!r) return i.reply(secret('Ce signalement n’existe plus.'));
    const state = `${id === 'gvr_done' ? 'Traité' : 'Rejeté'} par ${i.user.username}.`;
    r.state = state; store.save();
    const user = await i.client.users.fetch(r.user).catch(() => null);
    await user?.send({ components: [card(null, ['## Signalement de giveaway', `Ton signalement n°${r.n} (${r.prize}) sur **${i.guild.name}** a été ${id === 'gvr_done' ? 'traité' : 'rejeté'} par le staff.`])], flags: V2 }).catch(() => {});
    return i.update({ components: [staffCard(r, state)], flags: V2, allowedMentions: NONE });
  }
}

module.exports = { command, onInteraction, panel };
