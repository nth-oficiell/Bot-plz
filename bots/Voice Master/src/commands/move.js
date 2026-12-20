const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { msg } = require("../lib/v2");
const channelType = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

module.exports = {
    name: "move",
    description: "Deplace un membre vers un autre salon vocal",
    arguments: "<member> <channel>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const raw = args[0] || "";
        const member = message.mentions.members.first() || message.guild.members.cache.get(raw) || (/^\d+$/.test(raw) ? await message.guild.members.fetch(raw).catch(() => null) : null);
        if (!member) return message.channel.send(msg(`Aucun membre trouve pour \`${raw || "rien"}\``));
        if (!member.voice.channel) return message.channel.send(msg(`${member.user.username} n'est connecte dans aucun salon vocal`));

        const arg = args[1];
        const channel = message.mentions.channels.first() || (arg ? (message.guild.channels.cache.get(arg) || await message.guild.channels.fetch(arg).catch(() => null)) : null);
        if (!channel || !channelType.includes(channel.type)) return message.channel.send(msg("Veuillez mentionner un salon vocal valide"));

        member.voice.setChannel(channel)
            .then(() => message.channel.send(msg(`${member.user.username} a ete deplace vers ${channel}`)))
            .catch(() => message.channel.send(msg(`Je ne peux pas deplacer ${member.user.username}`)));
    },
    async executeSlash(client, interaction) {
        const member = interaction.options.getMember('member');
        const channel = interaction.options.getChannel('channel');

        if (!member) return interaction.reply(msg("Aucun membre trouve", { ephemeral: true }));
        if (!member.voice.channel) return interaction.reply(msg(`${member.user.username} n'est connecte dans aucun salon vocal`, { ephemeral: true }));
        if (!channel || !channelType.includes(channel.type)) return interaction.reply(msg("Veuillez mentionner un salon vocal valide", { ephemeral: true }));

        member.voice.setChannel(channel)
            .then(() => interaction.reply(msg(`${member.user.username} a ete deplace vers ${channel}`, { ephemeral: true })))
            .catch(() => interaction.reply(msg(`Je ne peux pas deplacer ${member.user.username}`, { ephemeral: true })));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addUserOption(o => o.setName('member').setDescription('Membre a deplacer').setRequired(true))
            .addChannelOption(o => o.setName('channel').setDescription('Salon vocal de destination').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
    }
}
