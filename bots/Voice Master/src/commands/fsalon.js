const { SlashCommandBuilder } = require("discord.js");
const { panelPayload } = require("../lib/tempvoc");

module.exports = {
    name: "fsalon",
    description: "Envoyer le panneau de gestion des salons vocaux temporaires.",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    hide: true,
    async executeSlash(client, interaction) {
        interaction.reply(panelPayload(interaction.channel)).catch(() => {});
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(0)
            .setContexts(0)
    }
}
