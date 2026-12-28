const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { card, error, imageOf } = require('../utils/v2');
const { findUser } = require('../utils/find');

function change(client, user, reason) {
    const e = client.db[user.id];
    const before = e.reason;
    e.reason = reason.slice(0, 500);
    client.saveDB();
    return card({
        title: 'Raison corrigée',
        thumb: imageOf(user),
        body: [
            `**Utilisateur :** ${user} (\`${user.id}\`)`,
            `**Avant :** ${before}\n**Maintenant :** ${e.reason}`,
            '-# Les bans déjà faits gardent l’ancienne raison dans la liste de Discord.'
        ]
    });
}

module.exports = {
    name: "raison",
    description: "Corriger la raison d'une blacklist.",
    arguments: "<utilisateur> <raison>",
    aliases: ['reason'],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const user = await findUser(client, message, args);
        if (!user) return message.channel.send(error(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(error(`\`${user.displayName}\` n'est pas blacklist`));
        const reason = args.slice(1).join(' ').trim();
        if (!reason) return message.channel.send(error('Écris la nouvelle raison après le membre.'));
        return message.channel.send(change(client, user, reason));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(error(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        return interaction.reply(change(client, user, interaction.options.getString('raison')));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur blacklist").setRequired(true))
            .addStringOption(o => o.setName('raison').setDescription('La nouvelle raison').setMaxLength(500).setRequired(true));
    }
}
