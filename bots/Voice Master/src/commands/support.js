const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { card, linkRow } = require('../lib/v2');

const SUPPORT_LINK = 'https://discord.gg/qc66WNmGfx';
const build = () => card({
    title: 'Support',
    body: 'Une question, un souci ou une suggestion ? Rejoins le serveur support.',
    rows: [linkRow('Rejoindre le support', SUPPORT_LINK)]
});

module.exports = {
    name: 'support',
    description: 'Afficher le serveur support du bot.',
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: false,
    hide: false,
    async execute(client, message) {
        message.channel.send(build()).catch(() => {});
    },
    async executeSlash(client, interaction) {
        interaction.reply(build()).catch(() => {});
    },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
};
