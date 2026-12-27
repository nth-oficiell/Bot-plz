const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { msg, edit, result, fail } = require("../lib/v2");
const channelType = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

async function run(guild, channel) {
    let i = 0;
    for (const member of guild.members.cache.filter(m => !m.user.bot && m.voice?.channelId && m.voice.channelId !== channel.id).values()) {
        try { await member.voice.setChannel(channel); i++; } catch { }
    }
    return i;
}

module.exports = {
    name: "voicemoveall",
    description: "Déplace les membres de tous les salons vocaux vers un autre salon vocal",
    arguments: "<channel>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const arg = args[0];
        const channel = message.mentions.channels.first() || (arg ? (message.guild.channels.cache.get(arg) || await message.guild.channels.fetch(arg).catch(() => null)) : null);
        if (!channel || !channelType.includes(channel.type)) return message.channel.send(msg(fail("Veuillez mentionner un salon vocal valide")));

        const i = await run(message.guild, channel);
        message.channel.send(msg(result(i, 'Membres déplacés', `**${i}** membre(s) déplacé(s) dans ${channel}`, 'Aucun membre déplacé : personne à déplacer, ou il me manque la permission « Déplacer des membres ».')));
    },
    async executeSlash(client, interaction) {
        const channel = interaction.options.getChannel('salon');
        if (!channel || !channelType.includes(channel.type)) return interaction.reply(msg(fail("Veuillez mentionner un salon vocal valide"), { ephemeral: true }));

        await interaction.deferReply({ flags: 64 });
        const i = await run(interaction.guild, channel);
        await interaction.editReply(edit(result(i, 'Membres déplacés', `**${i}** membre(s) déplacé(s) dans ${channel}`, 'Aucun membre déplacé : personne à déplacer, ou il me manque la permission « Déplacer des membres ».')));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addChannelOption(o => o.setName('salon').setDescription('Salon vocal de destination').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
    }
}
