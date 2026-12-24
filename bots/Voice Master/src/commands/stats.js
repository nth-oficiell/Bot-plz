const { SlashCommandBuilder } = require("discord.js");
const { postPanel } = require("../lib/stats");
const { msg, done, fail } = require("../lib/v2");

module.exports = {
    name: "stats",
    description: "Envoyer le panneau de statistiques du serveur (mis à jour automatiquement).",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message) {
        await message.guild.members.fetch({ withPresences: true }).catch(() => {});
        await postPanel(message.channel).catch(() => message.channel.send(msg(fail("Impossible d'envoyer le panneau dans ce salon."))));
        message.delete().catch(() => {});
    },
    async executeSlash(client, interaction) {
        await interaction.deferReply({ flags: 64 });
        await interaction.guild.members.fetch({ withPresences: true }).catch(() => {});
        try {
            await postPanel(interaction.channel);
            interaction.editReply({ ...msg(done("Panneau envoyé", "Le panneau de statistiques se met à jour toutes les minutes.")), flags: 32768 });
        } catch {
            interaction.editReply({ ...msg(fail("Impossible d'envoyer le panneau dans ce salon (permissions ?).")), flags: 32768 });
        }
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(0)
            .setContexts(0)
    }
}
