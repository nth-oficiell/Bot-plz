const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { msg } = require('../lib/v2');

const SUPPORT_LINK = 'https://discord.gg/qc66WNmGfx';

module.exports = {
    name: 'support',
    description: 'Afficher le serveur support du bot.',
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    hide: false,
    async execute(client, message) {
        message.channel.send(msg(`## Support\nServeur support : ${SUPPORT_LINK}`)).catch(() => {});
    },
    async executeSlash(client, interaction) {
        interaction.reply(msg(`## Support\nServeur support : ${SUPPORT_LINK}`)).catch(() => {});
    },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
};
