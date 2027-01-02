const {
  SlashCommandBuilder, InteractionContextType, PermissionFlagsBits, ChannelType,
  ActionRowBuilder, MessageFlags,
} = require('discord.js');
const { card } = require('../src/v2');
const { controls, menu } = require('../src/player');

// Panneau fixe : voir src/buttons.js et events/interactionCreate.js pour le routage.
const rows = () => [
  new ActionRowBuilder().addComponents(
    ...controls(false).components.map((b, n) => (n ? b : b.setLabel('Pause ou reprendre'))),
  ),
  menu(null, [['back', 'Morceau précédent'], ['nowplaying', 'Voir le morceau en cours'], ['lyrics', 'Paroles'], ['save', 'Recevoir le morceau en message privé']]),
];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('controller')
    .setDescription('Envoie un panneau de boutons pour contrôler la musique (administrateur)')
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addChannelOption((o) => o
      .setName('salon')
      .setDescription('Le salon textuel où envoyer le panneau (celui-ci par défaut)')
      .addChannelTypes(ChannelType.GuildText)),
  async execute(i) {
    const channel = i.options.getChannel('salon') || i.channel;
    if (!channel || channel.type !== ChannelType.GuildText) {
      return i.reply({ ...card({ title: 'Action impossible', body: 'Choisis un salon textuel.', footer: null, color: 0xED4245 }), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    }
    const perms = channel.permissionsFor(i.guild.members.me);
    if (perms && !perms.has(PermissionFlagsBits.SendMessages)) {
      return i.reply({ ...card({ title: 'Action impossible', body: `Je ne peux pas envoyer de message dans <#${channel.id}>.`, footer: null, color: 0xED4245 }), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
    }
    const panel = card({
      title: 'Contrôleur musique',
      desc: 'Contrôle la musique de ce serveur. Tu dois être dans le salon vocal du bot.',
      rows: rows(),
    });
    await channel.send({ components: panel.components, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    return i.reply({
      ...card({ title: 'Panneau envoyé', body: `Le panneau de contrôle a été envoyé dans <#${channel.id}>.`, footer: null }),
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  },
};
