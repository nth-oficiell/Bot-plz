const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { note } = require('../utils/v2');

module.exports = {
    name: "unblacklistall",
    description: "Unblacklist tous les utilisateurs blacklist.",
    aliases: ['unblall'],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message) {
        const n = Object.keys(client.db).length;
        client.db = {};
        client.saveDB();
        return message.channel.send(note(`**${n}** utilisateurs ont été unblacklist.`));
    },
    async executeSlash(client, interaction) {
        const n = Object.keys(client.db).length;
        client.db = {};
        client.saveDB();
        return interaction.reply(note(`**${n}** utilisateurs ont été unblacklist.`));
    },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
}
