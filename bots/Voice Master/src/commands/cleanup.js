const { SlashCommandBuilder, ChannelType } = require("discord.js");
const { msg, edit, result, fail } = require("../lib/v2");
const channelType = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

async function run(channel) {
    let i = 0;
    for (const member of channel.members.filter(m => !m.user?.bot).values()) {
        try { await member.voice.disconnect(); i++; } catch { }
    }
    return i;
}

module.exports = {
    name: "cleanup",
    description: "Déconnecte tous les membres d'un salon vocal",
    arguments: "<channel>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const arg = args[0];
        const channel = message.mentions.channels.first() || (arg ? (message.guild.channels.cache.get(arg) || await message.guild.channels.fetch(arg).catch(() => null)) : null);
        if (!channel || !channelType.includes(channel.type)) return message.channel.send(msg(fail("Veuillez mentionner un salon vocal valide")));
        if (channel.members.size === 0) return message.channel.send(msg(fail("Il n'y a aucun membre dans ce salon vocal")));

        const i = await run(channel);
        message.channel.send(msg(result(i, 'Salon vidé', `**${i}** membre(s) déconnecté(s) du salon ${channel}`, 'Aucun membre déconnecté : il me manque la permission « Déplacer des membres ».')));
    },
    async executeSlash(client, interaction) {
        const channel = interaction.options.getChannel('channel');
        if (!channel || !channelType.includes(channel.type)) return interaction.reply(msg(fail("Veuillez mentionner un salon vocal valide"), { ephemeral: true }));
        if (channel.members.size === 0) return interaction.reply(msg(fail("Il n'y a aucun membre dans ce salon vocal"), { ephemeral: true }));

        await interaction.deferReply({ flags: 64 });
        const i = await run(channel);
        await interaction.editReply(edit(result(i, 'Salon vidé', `**${i}** membre(s) déconnecté(s) du salon ${channel}`, 'Aucun membre déconnecté : il me manque la permission « Déplacer des membres ».')));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addChannelOption(o => o.setName('channel').setDescription('Salon vocal à nettoyer').addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice).setRequired(true))
    }
}
