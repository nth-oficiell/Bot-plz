const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { note } = require('../utils/v2');
const { findUser } = require('../utils/find');

async function doRevive(client, user) {
    let unban = 0, notban = 0;
    for (const guild of client.guilds.cache.values()) {
        try { await guild.bans.remove(user); unban++; } catch { notban++; }
    }
    delete client.db[user.id];
    client.saveDB();
    return `**${user.displayName}** a été unblacklist.\nIl a été **débanni** de **${unban} serveurs**.\nIl n'a pas pu être **débanni** de **${notban} serveurs**.`;
}

module.exports = {
    name: "revive",
    description: "Unblacklist un utilisateur et le débanni des serveurs.",
    arguments: "<utilisateur>",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const user = await findUser(client, message, args);
        if (!user) return message.channel.send(note(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(note(`\`${user.displayName}\` n'est pas blacklist`));
        return message.channel.send(note(await doRevive(client, user)));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(note(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        await interaction.deferReply();
        return interaction.editReply(note(await doRevive(client, user)));
    },
    get data() {
        return new SlashCommandBuilder().setName(this.name).setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à revive").setRequired(true));
    }
}
