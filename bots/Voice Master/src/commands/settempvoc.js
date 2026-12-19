const {
    SlashCommandBuilder, ChannelType, ActionRowBuilder, ChannelSelectMenuBuilder, ContainerBuilder, MessageFlags
} = require("discord.js");
const db = require("../lib/db");
const { PINK, text, sep } = require("../lib/v2");

function payload(guild, ephemeral) {
    const current = db.get().generators[guild.id];
    const container = new ContainerBuilder()
        .setAccentColor(PINK)
        .addTextDisplayComponents(text("## Vocaux temporaires"))
        .addSeparatorComponents(sep())
        .addTextDisplayComponents(text([
            "Choisissez le salon vocal **generateur** dans le menu ci-dessous.",
            "Quand un membre le rejoint, un vocal a son nom est cree dans la meme categorie, et supprime quand il est vide.",
            "",
            `**Generateur actuel :** ${current ? `<#${current}>` : "aucun"}`
        ].join("\n")))
        .addActionRowComponents(
            new ActionRowBuilder().addComponents(
                new ChannelSelectMenuBuilder()
                    .setCustomId("settempvoc_select")
                    .setPlaceholder("Choisir le salon vocal generateur")
                    .setChannelTypes(ChannelType.GuildVoice)
                    .setMinValues(1)
                    .setMaxValues(1)
            )
        );
    return {
        components: [container],
        flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
        allowedMentions: { parse: [] }
    };
}

module.exports = {
    name: "settempvoc",
    description: "Definir le salon vocal generateur de vocaux temporaires.",
    aliases: [],
    permissions: [],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message) {
        message.channel.send(payload(message.guild, false)).catch(() => {});
    },
    async executeSlash(client, interaction) {
        interaction.reply(payload(interaction.guild, true)).catch(() => {});
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .setDefaultMemberPermissions(0)
            .setContexts(0)
    }
}
