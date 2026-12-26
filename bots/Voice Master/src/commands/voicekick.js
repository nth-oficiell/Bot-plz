const { SlashCommandBuilder } = require("discord.js");
const { msg, done, fail } = require("../lib/v2");

module.exports = {
    name: "kick",
    description: "Déconnecte un membre du salon vocal",
    arguments: "<member>",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const raw = args[0] || "";
        const member = message.mentions.members.first() || message.guild.members.cache.get(raw) || (/^\d+$/.test(raw) ? await message.guild.members.fetch(raw).catch(() => null) : null);
        if (!member) return message.channel.send(msg(fail(`Aucun membre trouvé pour \`${raw || "rien"}\``)));
        if (!member.voice.channel) return message.channel.send(msg(fail(`${member.user.username} n'est connecté dans aucun salon vocal`)));

        member.voice.disconnect()
            .then(() => message.channel.send(msg(done('Membre déconnecté', `**${member.user.username}** a été déconnecté`))))
            .catch(() => message.channel.send(msg(fail(`Je ne peux pas déconnecter ${member.user.username}`))));
    },
    async executeSlash(client, interaction) {
        const member = interaction.options.getMember('member');
        if (!member) return interaction.reply(msg(fail("Membre introuvable"), { ephemeral: true }));
        if (!member.voice.channel) return interaction.reply(msg(fail(`${member.user.username} n'est connecté dans aucun salon vocal`), { ephemeral: true }));

        member.voice.disconnect()
            .then(() => interaction.reply(msg(done('Membre déconnecté', `**${member.user.username}** a été déconnecté`), { ephemeral: true })))
            .catch(() => interaction.reply(msg(fail(`Je ne peux pas déconnecter ${member.user.username}`), { ephemeral: true })));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
            .addUserOption(o => o.setName('member').setDescription('Membre à déconnecter').setRequired(true))
    }
}
