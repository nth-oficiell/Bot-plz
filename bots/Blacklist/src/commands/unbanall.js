const { SlashCommandBuilder, PermissionsBitField } = require('discord.js');
const { note } = require('../utils/v2');

module.exports = {
    name: "unbanall",
    description: "Débanni tous les utilisateurs bannis du serveur.",
    aliases: [],
    permissions: [PermissionsBitField.Flags.ViewChannel],
    guildOwnerOnly: false,
    botOwnerOnly: true,
    async execute(client, message) {
        const bans = await message.guild.bans.fetch().catch(() => {});
        if (!bans || bans.size == 0) return message.channel.send(note("Aucun utilisateur n'est banni sur le serveur"));
        bans.forEach(ban => message.guild.bans.remove(ban.user).catch(() => {}));
        return message.channel.send(note(`**${bans.size}** utilisateurs ont été **débannis**.`));
    },
    async executeSlash(client, interaction) {
        const bans = await interaction.guild.bans.fetch().catch(() => {});
        if (!bans || bans.size == 0) return interaction.reply(note("Aucun utilisateur n'est banni sur le serveur", { ephemeral: true }));
        bans.forEach(ban => interaction.guild.bans.remove(ban.user).catch(() => {}));
        return interaction.reply(note(`**${bans.size}** utilisateurs ont été **débannis**.`));
    },
    get data() { return new SlashCommandBuilder().setName(this.name).setDescription(this.description); }
}
