const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { success } = require('../utils/v2');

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
        return message.channel.send(success('Blacklist vidée', `**${n}** utilisateur${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''} de la blacklist.`));
    },
    async executeSlash(client, interaction) {
        const n = Object.keys(client.db).length;
        client.db = {};
        client.saveDB();
        return interaction.reply(success('Blacklist vidée', `**${n}** utilisateur${n > 1 ? 's' : ''} retiré${n > 1 ? 's' : ''} de la blacklist.`));
    },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
}
