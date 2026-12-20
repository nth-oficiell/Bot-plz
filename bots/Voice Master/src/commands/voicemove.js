const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { msg, edit } = require("../lib/v2");
const channelType = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

async function run(from, to) {
    let i = 0;
    for (const member of from.members.filter(m => !m.user?.bot).values()) {
        try { await member.voice.setChannel(to); i++; } catch { }
    }
    return i;
}

module.exports = {
    name: "voicemove",
    description: "Deplace les membres d'un salon vocal vers un autre salon vocal",
    arguments: "<channel1> <channel2>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const mentioned = [...message.mentions.channels.values()];
        const arg1 = args[0], arg2 = args[1];
        const channel = mentioned[0] || (arg1 ? (message.guild.channels.cache.get(arg1) || await message.guild.channels.fetch(arg1).catch(() => null)) : null);
        const channel2 = mentioned[1] || (arg2 ? (message.guild.channels.cache.get(arg2) || await message.guild.channels.fetch(arg2).catch(() => null)) : null);

        if (!channel || !channelType.includes(channel.type)) return message.channel.send(msg("Veuillez mentionner un salon vocal valide"));
        if (!channel2 || !channelType.includes(channel2.type)) return message.channel.send(msg("Veuillez mentionner un autre salon vocal valide"));
        if (channel.members.filter(m => !m.user?.bot).size === 0) return message.channel.send(msg("Il n'y a aucun membre dans ce salon vocal"));

        const i = await run(channel, channel2);
        message.channel.send(msg(`${i} membre(s) deplace(s) dans ${channel2}`));
    },
    async executeSlash(client, interaction) {
        const channel = interaction.options.getChannel('salon');
        const channel2 = interaction.options.getChannel('salon2');

        if (!channel || !channelType.includes(channel.type)) return interaction.reply(msg("Veuillez mentionner un salon vocal valide", { ephemeral: true }));
        if (!channel2 || !channelType.includes(channel2.type)) return interaction.reply(msg("Veuillez mentionner un autre salon vocal valide", { ephemeral: true }));
        if (channel.members.filter(m => !m.user?.bot).size === 0) return interaction.reply(msg("Il n'y a aucun membre dans ce salon vocal", { ephemeral: true }));

        await interaction.deferReply({ flags: 64 });
        const i = await run(channel, channel2);
        await interaction.editReply(edit(`${i} membre(s) deplace(s) dans ${channel2}`));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addChannelOption(o => o.setName('salon').setDescription('Salon vocal source').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
            .addChannelOption(o => o.setName('salon2').setDescription('Salon vocal de destination').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
    }
}
