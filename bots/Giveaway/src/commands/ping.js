const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { panel } = require("../utils/v2");

module.exports = {
    name: "ping",
    description: "Afficher le ping du bot.",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    hide: true,
    async execute(client, message, args) {
        message.reply(panel('Latence', `**Ping :** \`${client.ws.ping} ms\``)).catch(() => {});
    },
    async executeSlash(client, interaction) {
        interaction.reply(panel('Latence', `**Ping :** \`${client.ws.ping} ms\``)).catch(() => {});
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
    }
}
