const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { card, commandLines, fit, imageOf } = require("../lib/v2");

function helpPayload(client, prefix) {
    const list = [...client.commands.filter(c => !c.hide).values()];
    return card({
        title: 'Voice',
        desc: 'Gère les salons vocaux de ton serveur.',
        thumb: imageOf(client.user),
        body: [
            fit(commandLines(list, prefix)),
            '-# `<x>` obligatoire · `[x]` facultatif'
        ],
        footer: `Préfixe actuel : ${prefix}  ·  © Glow Bots`
    });
}

module.exports = {
    name: "help",
    description: "Afficher les commandes du bot.",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    hide: true,
    async execute(client, message) {
        message.channel.send(helpPayload(client, client.config.prefix));
    },
    async executeSlash(client, interaction) {
        interaction.reply(helpPayload(client, "/"));
    },
    get data() {
        return new SlashCommandBuilder().setName(this.name).setDescription(this.description)
    }
}
