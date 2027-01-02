const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const giveaway = require("../giveaway");

module.exports = {
    name: "giveaway",
    description: "Envoie un panel pour créer un giveaway",
    arguments: "",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ManageMessages],
    guildOwnerOnly: false,
    botOwnerOnly: false,

    async execute(client, message) {
        return message.channel.send(giveaway.panel.view(message.guild, message.author.id));
    },

    async executeSlash(client, interaction) {
        return interaction.reply(giveaway.panel.view(interaction.guild, interaction.user.id));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.slashName ?? this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(this.permissions.length ? this.permissions[0] : 0)
    }
}
