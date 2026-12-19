const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { container, separator, text, payload } = require("../utils/v2");

function build(client, prefix) {
    const body = "*Les paramètres entre **`<>`** sont obligatoires, alors que ceux entre **`[]`** sont facultatifs.*\n\n"
        + client.commands
            .filter(c => !c.hide)
            .map(c => `**\`${prefix}${c.name}${c.arguments ? ` ${c.arguments}` : ''}\`**\n${c.description}`)
            .join('\n\n')
        + `\n\n-# ${client.user.displayName} • Préfixe actuel : ${prefix}`;
    const c = container("Giveaways", body);
    c.addSeparatorComponents(separator()).addTextDisplayComponents(text("-# © NexStudio"));
    return payload(c);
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
