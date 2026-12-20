const { MessageFlags, ButtonBuilder, ButtonStyle } = require('discord.js');
const { data, save } = require('../utils/db');
const { text, row, v2, v2eph } = require('../utils/ui');
const { isStaff } = require('../utils/perms');
const T = require('../utils/ticket');

const staff = i => isStaff(i.member, i.user);
const staffOnly = i => i.reply(v2eph([text('Cette action est réservée au staff.')]));

module.exports = {
  ticket_panel_channel: async i => {
    if (!staff(i)) return staffOnly(i);
    const ch = i.channels.first();
    try { await ch.send(T.supportPanel()); }
    catch { return i.update(v2eph([text("Impossible d'envoyer le panneau dans ce salon : il me manque la permission **Envoyer des messages**.")])); }
    return i.update(v2eph([text(`Le panneau du centre de support a été envoyé dans <#${ch.id}>.`)]));
  },

  ticket_category: async i => {
    if (!staff(i)) return staffOnly(i);
    const cat = i.channels.first();
    if (data.settings[i.guildId]?.ticketCategory !== cat.id) {
      data.settings[i.guildId] = { ...(data.settings[i.guildId] || {}), ticketCategory: cat.id };
      save();
    }
    const ok = cat.permissionsFor(i.guild.members.me)?.has('ManageChannels');
    return i.update(v2eph([text(`Les tickets s'ouvriront dans la catégorie <#${cat.id}>.${ok ? '' : "\n\nAttention : il me manque la permission **Gérer les salons** dans cette catégorie, je ne pourrai pas créer de tickets."}`)]));
  },

  ticket_help: async i => {
    await i.reply(T.helpAnswer(i.values[0]));
  },

  ticket_open: (i, type) => (T.TYPES[type] ? i.showModal(T.ticketModal(type)) : null),

  ticket_modal: async (i, type) => {
    if (!T.TYPES[type]) return;
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const fields = {
      title: i.fields.getTextInputValue('title').trim(),
      details: i.fields.getTextInputValue('details').trim(),
      bot: type === 'bug' ? i.fields.getTextInputValue('bot').trim() : ''
    };
    const r = await T.createTicket(i, type, fields);
    if (r.error) return i.editReply(v2([text(r.error)]));
    return i.editReply(v2([text(`Votre ticket a été créé : <#${r.channel.id}>`)]));
  },

  ticket_claim: async i => {
    const t = data.tickets[i.channelId];
    if (!t) return i.reply(v2eph([text("Ce salon n'est pas un ticket.")]));
    if (!staff(i)) return staffOnly(i);
    if (t.claimedBy) return i.reply(v2eph([text(`Ce ticket est déjà pris en charge par <@${t.claimedBy}>.`)]));
    t.claimedBy = i.user.id;
    save();
    return i.update(T.withAccent(T.ticketView(t)));
  },

  ticket_close: async i => {
    const t = data.tickets[i.channelId];
    if (!t) return i.reply(v2eph([text("Ce salon n'est pas un ticket.")]));
    if (!(staff(i) || i.user.id === t.userId)) return i.reply(v2eph([text('Seuls le créateur du ticket et le staff peuvent le fermer.')]));
    return i.reply(v2eph([
      text('Voulez-vous vraiment fermer ce ticket ?'),
      row(new ButtonBuilder().setCustomId('ticket_close_confirm').setLabel('Confirmer la fermeture').setStyle(ButtonStyle.Danger))
    ]));
  },

  ticket_close_confirm: async i => {
    const t = data.tickets[i.channelId];
    if (!t) return i.reply(v2eph([text("Ce salon n'est pas un ticket.")]));
    if (!(staff(i) || i.user.id === t.userId)) return i.reply(v2eph([text('Seuls le créateur du ticket et le staff peuvent le fermer.')]));
    const ch = i.channel;
    delete data.tickets[ch.id];
    save();
    await i.update(v2eph([text('Le ticket sera fermé dans 5 secondes.')]));
    T.logClosed(i.client, t, i.user);
    (i.client.users.cache.get(t.userId) ?? i.client.users.fetch(t.userId)).then(u => u.send(v2([text(`Votre ticket n°${t.id} (${T.TYPES[t.type].label}) a été fermé.`)]))).catch(() => {});
    setTimeout(() => ch.delete(`Ticket ${t.id} fermé par ${i.user.username}`).catch(() => {}), 5000);
  }
};
