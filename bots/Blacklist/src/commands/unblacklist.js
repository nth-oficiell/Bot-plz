const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { error, success } = require('../utils/v2');
const { findUser } = require('../utils/find');

module.exports = {
    name: "unblacklist",
    description: "Unblacklist un utilisateur.",
    arguments: "<utilisateur>",
    aliases: ['unbl'],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const user = await findUser(client, message, args);
        if (!user) return message.channel.send(error(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(error(`\`${user.displayName}\` n'est pas blacklist`));
        delete client.db[user.id];
        client.saveDB();
        return message.channel.send(success('Blacklist retirée', `**${user.displayName}** n'est plus blacklist.`));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(error(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        delete client.db[user.id];
        client.saveDB();
        return interaction.reply(success('Blacklist retirée', `**${user.displayName}** n'est plus blacklist.`));
    },
    get data() {
        return new SlashCommandBuilder().setName(this.name).setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à unblacklist").setRequired(true));
    }
}
