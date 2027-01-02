const {
    SlashCommandBuilder, ChannelType, ActionRowBuilder, ChannelSelectMenuBuilder
} = require("discord.js");
const db = require("../lib/db");
const { card, imageOf } = require("../lib/v2");

function menuFor(current) {
    const menu = new ChannelSelectMenuBuilder()
        .setCustomId("settempvoc_select")
        .setPlaceholder("Choisir le salon vocal générateur")
        .setChannelTypes(ChannelType.GuildVoice)
        .setMinValues(1)
        .setMaxValues(1);
    return current ? menu.setDefaultChannels(current) : menu;
}

function payload(guild, ephemeral) {
    const current = db.get().generators[guild.id];
    return card({
        title: "Vocaux temporaires",
        desc: "Chaque membre peut avoir son propre salon vocal.",
        thumb: imageOf(guild),
        body: [
            [
                "Choisis le salon **générateur** : un membre le rejoint, un vocal à son nom est créé dans la même catégorie.",
                "Le vocal est supprimé quand il est vide."
            ].join("\n"),
            `**Générateur :** ${guild.channels.cache.has(current) ? `<#${current}>` : "*à choisir*"}`
        ],
        rows: [
            new ActionRowBuilder().addComponents(menuFor(guild.channels.cache.has(current) ? current : null))
        ]
    }, { ephemeral });
}

module.exports = {
    name: "settempvoc",
    description: "Définir le salon vocal générateur de vocaux temporaires.",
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
