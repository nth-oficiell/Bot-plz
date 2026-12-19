const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { MessageFlags } = require("discord.js");
const { box, sep, text } = require("../lib/v2");

function lines(client, prefix) {
    const all = [...(client.commands?.values?.() || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return [
        `**Toutes les commandes (${all.length})**`,
        `Prefixe actuel : \`${prefix}\``,
        "",
        ...all.map(c => `**\`${prefix}${c.name}${c.arguments ? ` ${c.arguments}` : ''}\`** — ${c.description || ''}`),
        "",
        `-# ${client.user?.displayName || "Bot"} - Prefixe actuel : ${prefix}`
    ].join("\n");
}

function onepagePayload(client, prefix) {
    const c = box(lines(client, prefix)).addSeparatorComponents(sep()).addTextDisplayComponents(text("-# © NexStudio"));
    return { components: [c], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

module.exports = {
    name: "onepage",
    description: "Afficher toutes les commandes du bot sur une seule page.",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    hide: true,
    async execute(client, message) { return message.channel.send(onepagePayload(client, client.config.prefix)); },
    async executeSlash(client, interaction) { return interaction.reply(onepagePayload(client, "/")); },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
};
