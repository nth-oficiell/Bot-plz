const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { msg, edit } = require("../lib/v2");
const channelType = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

async function run(guild, channel) {
    let i = 0;
    for (const member of guild.members.cache.filter(m => !m.user.bot && m.voice?.channelId && m.voice.channelId !== channel.id).values()) {
        try { await member.voice.setChannel(channel); i++; } catch { }
    }
    return i;
}

module.exports = {
    name: "bringall",
    description: "Deplace tous les membres en vocal dans un salon",
    arguments: "<channel>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const arg = args[0];
        const channel = message.mentions.channels.first() || (arg ? (message.guild.channels.cache.get(arg) || await message.guild.channels.fetch(arg).catch(() => null)) : null);
        if (!channel || !channelType.includes(channel.type)) return message.channel.send(msg("Veuillez mentionner un salon vocal valide"));

        const i = await run(message.guild, channel);
        message.channel.send(msg(`${i} membre(s) deplace(s) dans ${channel}`));
    },
    async executeSlash(client, interaction) {
        const channel = interaction.options.getChannel('channel');
        if (!channel || !channelType.includes(channel.type)) return interaction.reply(msg("Veuillez mentionner un salon vocal valide", { ephemeral: true }));

        await interaction.deferReply({ flags: 64 });
        const i = await run(interaction.guild, channel);
        await interaction.editReply(edit(`${i} membre(s) deplace(s) dans ${channel}`));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addChannelOption(o => o.setName('channel').setDescription('Salon vocal de destination').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
    }
}
