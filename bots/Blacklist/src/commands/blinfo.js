const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { card, error, imageOf } = require('../utils/v2');
const { findUser } = require('../utils/find');
const temps = require('../temps');

async function build(client, user) {
    await user.fetch();
    const e = client.db[user.id];
    const t = Math.round(user.createdTimestamp / 1000);
    const d = Math.round(e.date / 1000);
    const links = [
        user.avatar ? `[Avatar](https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=4096)` : 'Pas de photo de profil',
        user.banner ? `[Bannière](https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${user.banner.startsWith('a_') ? 'gif' : 'png'}?size=4096)` : 'Pas de bannière'
    ];
    return card({
        title: `Informations de ${user.displayName}`,
        thumb: imageOf(user),
        body: [
            `**Utilisateur :** ${user}\n**ID :** \`${user.id}\``,
            `**Compte créé :** <t:${t}> (<t:${t}:R>)\n**Âge du compte :** ${Math.floor((Date.now() - user.createdAt) / 1000 / 60 / 60 / 24)} jours`,
            `**Raison :** ${e.reason}\n**Blacklist par :** <@${e.authorId}> (\`${e.authorId}\`)\n**Date :** <t:${d}> (<t:${d}:R>)\n**Fin :** ${e.until ? temps.at(e.until) : 'jamais'}`,
            links.join('  ·  ')
        ]
    });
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
        if (!user) return message.channel.send(error(`Aucun utilisateur de trouvé pour \`${args[0] ?? 'rien'}\``));
        if (!client.db[user.id]) return message.channel.send(error(`\`${user.displayName}\` n'est pas blacklist`));
        return message.channel.send(await build(client, user));
    },
    async executeSlash(client, interaction) {
        const user = interaction.options.getUser('user');
        if (!client.db[user.id]) return interaction.reply(error(`\`${user.displayName}\` n'est pas blacklist`, { ephemeral: true }));
        return interaction.reply(await build(client, user));
    },
    get data() {
        return new SlashCommandBuilder()
            .setName(this.name)
            .setDescription(this.description)
            .addUserOption(o => o.setName('user').setDescription("L'utilisateur à consulter").setRequired(true));
    }
}
