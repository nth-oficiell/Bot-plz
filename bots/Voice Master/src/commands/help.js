const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { MessageFlags } = require("discord.js");
const { box, sep, text } = require("../lib/v2");

function lines(client, prefix) {
    return [
        "## Voice",
        "*Les parametres entre **`<>`** sont obligatoires, ceux entre **`[]`** sont facultatifs*",
        "",
        ...client.commands.filter(c => !c.hide).map(c => `**\`${prefix}${c.name}${c.arguments ? ` ${c.arguments}` : ''}\`**\n${c.description}`),
        "",
        `-# ${client.user.displayName} - Prefixe actuel : ${prefix}`
    ].join("\n");
}

function helpPayload(client, prefix) {
    const c = box(lines(client, prefix)).addSeparatorComponents(sep()).addTextDisplayComponents(text("-# © Glow Bots"));
    return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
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
