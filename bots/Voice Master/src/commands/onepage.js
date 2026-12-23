const { SlashCommandBuilder, PermissionsBitField } = require("discord.js");
const { card, fit, imageOf } = require("../lib/v2");

function onepagePayload(client, prefix) {
    const all = [...(client.commands?.values?.() || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const lines = all.map(c => `· **\`${prefix}${c.name}${c.arguments ? ` ${c.arguments}` : ''}\`** — ${c.description || ''}`);
    return card({
        title: 'Toutes les commandes',
        desc: `**${all.length}** commandes`,
        thumb: imageOf(client.user),
        body: fit(lines),
        footer: `Préfixe actuel : ${prefix}  ·  © Glow Bots`
    });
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
