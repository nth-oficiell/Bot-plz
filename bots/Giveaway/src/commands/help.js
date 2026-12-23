const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { card, commandLines, fit, imageOf } = require("../utils/v2");

function build(client, prefix) {
    const list = [...client.commands.filter(c => !c.hide).values()];
    return card({
        title: 'Giveaways',
        desc: 'Crée et gère les giveaways de ton serveur.',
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
    async execute(client, message, args) {
        return message.channel.send(build(client, client.config.prefix));
    },
    async executeSlash(client, interaction) {
        return interaction.reply(build(client, "/"));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
    }
}
