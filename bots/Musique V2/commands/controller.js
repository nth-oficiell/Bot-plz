const {
  SlashCommandBuilder, InteractionContextType, PermissionFlagsBits, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} = require('discord.js');
const { card } = require('../src/v2');

// Boutons persistants : voir src/buttons.js et events/interactionCreate.js pour le routage.
const btn = (id, label, style) => new ButtonBuilder().setCustomId(`musique:${id}`).setLabel(label).setStyle(style);

function rows() {
  const row1 = new ActionRowBuilder().addComponents(
    btn('back', 'Précédent', ButtonStyle.Secondary),
    btn('toggle', 'Lecture / Pause', ButtonStyle.Primary),
    btn('skip', 'Suivant', ButtonStyle.Secondary),
    btn('stop', 'Stop', ButtonStyle.Danger),
  );
  const row2 = new ActionRowBuilder().addComponents(
    btn('voldown', 'Vol –', ButtonStyle.Secondary),
    btn('volup', 'Vol +', ButtonStyle.Secondary),
    btn('shuffle', 'Mélanger', ButtonStyle.Secondary),
    btn('loop', 'Boucle', ButtonStyle.Secondary),
  );
  const row3 = new ActionRowBuilder().addComponents(
    btn('queue', 'File', ButtonStyle.Secondary),
    btn('nowplaying', 'En cours', ButtonStyle.Secondary),
    btn('lyrics', 'Paroles', ButtonStyle.Secondary),
    btn('save', 'Sauver', ButtonStyle.Secondary),
  );
  return [row1, row2, row3];
}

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
      desc: 'Utilise les boutons ci-dessous pour contrôler la musique de ce serveur.',
      rows: rows(),
    });
    await channel.send({ components: panel.components, flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } });
    return i.reply({
      ...card({ title: 'Panneau envoyé', body: `Le panneau de contrôle a été envoyé dans <#${channel.id}>.`, footer: null }),
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  },
};
