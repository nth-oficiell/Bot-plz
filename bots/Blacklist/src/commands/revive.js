const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { card, error, imageOf, GREEN } = require('../utils/v2');
const { findUser } = require('../utils/find');

async function doRevive(client, user) {
    let unban = 0, notban = 0;
    for (const guild of client.guilds.cache.values()) {
        try { await guild.bans.remove(user); unban++; } catch { notban++; }
    }
    delete client.db[user.id];
    client.saveDB();
    return card({
        title: 'Utilisateur débanni',
        thumb: imageOf(user),
        color: GREEN,
        body: [
            `**Utilisateur :** ${user} (\`${user.id}\`)\nIl n'est plus blacklist.`,
            `**Serveurs débannis :** ${unban}\n**Échecs :** ${notban}`
        ]
    });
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
        if (!user) return message.channel.send(error(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(error(`\`${user.displayName}\` n'est pas blacklist`));
        return message.channel.send(await doRevive(client, user));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(error(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        await interaction.deferReply();
        return interaction.editReply(await doRevive(client, user));
    },
    get data() {
        return new SlashCommandBuilder().setName(this.name).setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à revive").setRequired(true));
    }
}
