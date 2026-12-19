const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { panel, note } = require('../utils/v2');
const { findUser } = require('../utils/find');

async function build(client, user) {
    await user.fetch();
    const e = client.db[user.id];
    const t = Math.round(user.createdTimestamp / 1000);
    const d = Math.round(e.date / 1000);
    const body = [
        `**Pseudo** - \`${user.displayName}\``,
        `**ID** - \`${user.id}\` (${user})`,
        '',
        `**Date de création** - <t:${t}> <t:${t}:R>`,
        `**Jours depuis la création** - \`${Math.floor((Date.now() - user.createdAt) / 1000 / 60 / 60 / 24)}\``,
        '',
        `**Avatar** - ${user.avatar ? `[\`Lien de l'avatar\`](https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=4096)` : '`Pas de photo de profil`'}`,
        `**Bannière** - ${user.banner ? `[\`Lien de la bannière\`](https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${user.banner.startsWith('a_') ? 'gif' : 'png'}?size=4096)` : '`Pas de bannière`'}`,
        '',
        `**Blacklist par** - \`${e.authorId}\` (<@${e.authorId}>)`,
        `**Blacklist** - <t:${d}> <t:${d}:R>`,
        `**Blacklist pour** - \`${e.reason}\``
    ].join('\n');
    return panel(`Informations de ${user.displayName}`, body);
}

module.exports = {
    name: "blinfo",
    description: "Affiche les informations d'un utilisateur blacklist.",
    arguments: "<utilisateur>",
    aliases: ['blacklistinfo'],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message, args) {
        const user = await findUser(client, message, args);
        if (!user) return message.channel.send(note(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(note(`\`${user.displayName}\` n'est pas blacklist`));
        return message.channel.send(await build(client, user));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(note(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        return interaction.reply(await build(client, user));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à consulter").setRequired(true));
    }
}
