const { SlashCommandBuilder } = require("discord.js");
const { msg, edit } = require("../lib/v2");

module.exports = {
    name: "kick",
    description: "Deconnecte un membre du salon vocal",
    arguments: "<member>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const raw = args[0] || "";
        const member = message.mentions.members.first() || message.guild.members.cache.get(raw) || (/^\d+$/.test(raw) ? await message.guild.members.fetch(raw).catch(() => null) : null);
        if (!member) return message.channel.send(msg(`Aucun membre trouve pour \`${raw || "rien"}\``));
        if (!member.voice.channel) return message.channel.send(msg(`${member.user.username} n'est connecte dans aucun salon vocal`));

        member.voice.disconnect()
            .then(() => message.channel.send(msg(`${member.user.username} a ete deconnecte`)))
            .catch(() => message.channel.send(msg(`Je ne peux pas deconnecter ${member.user.username}`)));
    },
    async executeSlash(client, interaction) {
        const member = interaction.options.getMember('member');
        if (!member) return interaction.reply(msg("Membre introuvable", { ephemeral: true }));
        if (!member.voice.channel) return interaction.reply(msg(`${member.user.username} n'est connecte dans aucun salon vocal`, { ephemeral: true }));

        member.voice.disconnect()
            .then(() => interaction.reply(msg(`${member.user.username} a ete deconnecte`, { ephemeral: true })))
            .catch(() => interaction.reply(msg(`Je ne peux pas deconnecter ${member.user.username}`, { ephemeral: true })));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addUserOption(o => o.setName('member').setDescription('Membre a deconnecter').setRequired(true))
    }
}
