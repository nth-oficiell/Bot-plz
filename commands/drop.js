const { SlashCommandBuilder, ChannelType, ModalBuilder, LabelBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const config = require('../config');
const { text, sep, v2eph } = require('../utils/ui');
const G = require('../utils/gifts');

// Options d'un drop en attente du formulaire (titre / description).
const pending = (globalThis.__glowPendingDrops ??= new Map());

module.exports = {
  pending,
  data: new SlashCommandBuilder()
    .setName('drop')
    .setDescription('Drops : le premier qui clique gagne (owners)')
    .addSubcommand(sc => sc
      .setName('lancer')
      .setDescription('Lancer un drop dans un salon')
      .addChannelOption(o => o.setName('salon').setDescription('Salon du drop (par défaut : ici)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption(o => o.setName('bot').setDescription('Bot à gagner (donné automatiquement)').setAutocomplete(true))
      .addStringOption(o => o.setName('temps').setDescription('Durée du bot gagné : 1h, 12h, 1j, 7j, 1 mois, 1 an…').setAutocomplete(true).setMaxLength(20))
      .addStringOption(o => o.setName('lot').setDescription('Autre lot à gagner (ex : Nitro, code promo…), remis par le staff').setMaxLength(200))
      .addBooleanOption(o => o.setName('ping').setDescription('Pinger le rôle des drops (par défaut : oui s\'il existe)')))
    .addSubcommand(sc => sc
      .setName('role')
      .setDescription('Envoyer le bouton pour prendre le rôle pingé aux drops (rôle créé tout seul)')
      .addChannelOption(o => o.setName('salon').setDescription('Salon où envoyer le bouton (par défaut : ici)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))),

  autocomplete: i => {
    const f = i.options.getFocused(true);
    if (f.name === 'temps') return i.respond(G.durationChoices(f.value));
    const q = String(f.value).toLowerCase();
    return i.respond(G.giftProducts().filter(p => p.toLowerCase().includes(q)).slice(0, 25).map(p => ({ name: p, value: p })));
  },

  execute: async i => {
    if (!config.ownerIds.includes(i.user.id)) return i.reply(v2eph([text('Cette commande est réservée aux owners.')]));
    if (!i.guild) return i.reply(v2eph([text('Utilise cette commande dans un serveur.')]));
    const channel = i.options.getChannel('salon') || i.channel;
    if (!channel?.isTextBased?.() || !channel.send) return i.reply(v2eph([text('Je ne peux pas écrire dans ce salon.')]));

    if (i.options.getSubcommand() === 'role') {
      let role;
      try { role = await G.ensureDropRole(i.guild); }
      catch { return i.reply(v2eph([text('Je n\'arrive pas à créer le rôle : il me faut la permission **Gérer les rôles**.')])); }
      let msg;
      try { msg = await channel.send({ ...G.dropRoleView(role.id), allowedMentions: { parse: [] } }); }
      catch { return i.reply(v2eph([text(`Impossible d'envoyer le bouton dans <#${channel.id}> : vérifie mes permissions.`)])); }
      return i.reply(v2eph([text('## Rôle des drops'), sep(), text(`Le bouton est dans <#${channel.id}>. Les membres qui cliquent reçoivent <@&${role.id}>, pingé à chaque \`/drop lancer\`.\n-# Mon rôle doit être au-dessus de <@&${role.id}> pour pouvoir le donner.\n[Voir le message](${msg.url})`)]));
    }

    const product = i.options.getString('bot');
    const prize = i.options.getString('lot');
    if (!product && !prize) return i.reply(v2eph([text('Choisis un `bot` à gagner, ou décris un `lot`.')]));
    if (product && !G.giftProducts().includes(product)) return i.reply(v2eph([text(`Le bot **${product}** n'existe pas ou ne peut pas être offert.`)]));
    let dur = null;
    if (product) {
      const raw = i.options.getString('temps');
      if (!raw) return i.reply(v2eph([text('Indique la durée du bot gagné avec `temps` (ex : 1h, 1j, 7j, 1 mois).')]));
      dur = G.parseDuration(raw);
      if (!dur) return i.reply(v2eph([text(`Durée \`${raw}\` illisible. Exemples : \`30min\`, \`1h\`, \`2j\`, \`1 semaine\`, \`3 mois\`, \`1 an\` (de 10 minutes à 5 ans).`)]));
    }
    const wantPing = i.options.getBoolean('ping');
    const roleId = wantPing === false ? null : G.dropRoleId(i.guild.id);
    if (wantPing && !roleId) return i.reply(v2eph([text('Aucun rôle des drops sur ce serveur : crée-le avec `/drop role`.')]));

    const key = `${i.user.id}-${Date.now().toString(36)}`;
    pending.set(key, { channelId: channel.id, product, dur, prize, pingRoleId: roleId, at: Date.now() });
    for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60 * 1000) pending.delete(k);

    const title = product ? `Un bot ${product} à gagner` : G.DEFAULT_DROP_TITLE;
    return i.showModal(new ModalBuilder()
      .setCustomId(`gift_dropmodal:${key}`)
      .setTitle('Lancer le drop')
      .addLabelComponents(
        new LabelBuilder().setLabel('Titre').setTextInputComponent(
          new TextInputBuilder().setCustomId('title').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(80).setValue(title.slice(0, 80))),
        new LabelBuilder().setLabel('Description').setTextInputComponent(
          new TextInputBuilder().setCustomId('message').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(500).setValue(G.DEFAULT_DROP_TEXT))
      ));
  }
};
