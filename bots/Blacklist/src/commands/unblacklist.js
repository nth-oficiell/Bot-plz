const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { note } = require('../utils/v2');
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
        if (!user) return message.channel.send(note(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(note(`\`${user.displayName}\` n'est pas blacklist`));
        delete client.db[user.id];
        client.saveDB();
        return message.channel.send(note(`**${user.displayName}** a été unblacklist.`));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(note(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        delete client.db[user.id];
        client.saveDB();
        return interaction.reply(note(`**${user.displayName}** a été unblacklist.`));
    },
    get data() {
        return new SlashCommandBuilder().setName(this.name).setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à unblacklist").setRequired(true));
    }
}
