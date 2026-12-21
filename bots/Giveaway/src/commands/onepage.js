const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { container, separator, text, payload } = require("../utils/v2");

function build(client, prefix) {
    const all = [...(client.commands?.values?.() || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const lines = all.map(c => `- \`${prefix}${c.name}${c.arguments ? ` ${c.arguments}` : ''}\` — ${c.description || ''}`);
    const body = (`**Toutes les commandes (${all.length})**\nPréfixe : \`${prefix}\`\n\n${lines.join('\n')}`).slice(0, 3600);
    const c = container("One page", body);
    c.addSeparatorComponents(separator()).addTextDisplayComponents(text(`-# ${client.user?.displayName || "Bot"} • Préfixe actuel : ${prefix}`));
    c.addSeparatorComponents(separator()).addTextDisplayComponents(text("-# © Glow Bots"));
    return payload(c);
}

module.exports = {
    name: "onepage",
    description: "Afficher toutes les commandes du bot sur une seule page.",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    hide: true,
    async execute(client, message) { return message.channel.send(build(client, client.config.prefix)); },
    async executeSlash(client, interaction) { return interaction.reply(build(client, "/")); },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
};
